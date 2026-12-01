package support

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

func TestUncertainSendRecovery(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0"}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("recovery-owner@example.test")
	wid := owner.workspace("Recovery")
	other := owner.workspace("Other")
	secret, _ := s.seal([]byte("recovery-secret-token"))
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,secret,status) VALUES($1,'live','123',$3,'connected'),($2,'live','999',$3,'connected')`, wid, other, secret); err != nil {
		t.Fatal(err)
	}
	var contact, conversation string
	if err := pool.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'919876543210','Customer') RETURNING id`, wid).Scan(&contact); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO conversations(workspace_id,contact_id,last_inbound) VALUES($1,$2,now()) RETURNING id`, wid, contact).Scan(&conversation); err != nil {
		t.Fatal(err)
	}
	base := "/api/v1/workspaces/" + wid + "/conversations/" + conversation + "/messages"
	callback := func(phone, id, opaque, recipient, state string) {
		t.Helper()
		body := envelop(map[string]any{"metadata": map[string]string{"phone_number_id": phone}, "statuses": []any{map[string]string{"id": id, "status": state, "biz_opaque_callback_data": opaque, "recipient_id": recipient}}})
		if err := s.ingest(ctx, body); err != nil {
			t.Fatal(err)
		}
		digest := sha256.Sum256(body)
		var event string
		if err := pool.QueryRow(ctx, `SELECT id FROM webhook_events WHERE digest=$1`, hex.EncodeToString(digest[:])).Scan(&event); err != nil {
			t.Fatal(err)
		}
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
	}
	scenario, posts := "lost", 0
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		posts++
		if r.URL.Path != "/v24.0/123/messages" {
			t.Fatal(r.URL.Path)
		}
		var body map[string]any
		b, _ := io.ReadAll(r.Body)
		if err := json.Unmarshal(b, &body); err != nil {
			t.Fatal(err)
		}
		opaque, _ := body["biz_opaque_callback_data"].(string)
		if !strings.HasPrefix(opaque, "support:") {
			t.Fatal("missing callback correlation")
		}
		if scenario == "callback_first" {
			callback("123", "wamid.callback.first", opaque, "919876543210", "read")
		}
		if scenario == "lost" || scenario == "callback_first" {
			return nil, errors.New("timeout after provider acceptance recovery-secret-token")
		}
		status, response := 200, `{"messages":[{"id":"wamid.success"}]}`
		switch scenario {
		case "throttle":
			status = 429
		case "rejected":
			status = 400
		case "server_error":
			status = 503
		case "missing_id":
			response = `{}`
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(response))}, nil
	})}
	queue := func(key string) *river.Job[SendArgs] {
		t.Helper()
		var out map[string]string
		json.Unmarshal(owner.request("POST", base, map[string]any{"body": "Customer reply", "client_key": key}, 201), &out)
		return &river.Job[SendArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: SendArgs{Workspace: wid, Message: out["id"]}}
	}
	work := func(job *river.Job[SendArgs]) error { return (&sendWorker{s: s}).Work(ctx, job) }
	stateOf := func(job *river.Job[SendArgs]) string {
		t.Helper()
		var state, failure string
		if err := pool.QueryRow(ctx, `SELECT state,failure FROM messages WHERE workspace_id=$1 AND id=$2`, wid, job.Args.Message).Scan(&state, &failure); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(failure, "recovery-secret-token") {
			t.Fatal("secret leaked")
		}
		return state
	}
	job := queue("lost-response-001")
	if err := work(job); err != nil || stateOf(job) != "uncertain" || posts != 1 {
		t.Fatal("lost send was retried", err, posts)
	}
	owner.request("POST", base, map[string]any{"body": "Customer reply", "client_key": "lost-response-001"}, 200)
	if err := work(job); err != nil || posts != 1 {
		t.Fatal("uncertain job repeated POST", err)
	}
	owner.request("POST", base, map[string]any{"body": "Do not duplicate", "client_key": "blocked-next-send"}, 409)
	owner.request("POST", base, map[string]any{"body": "Checking with customer", "note": true, "client_key": "allowed-private-note"}, 201)
	callback("999", "wamid.recovered", "support:"+job.Args.Message, "919876543210", "read")
	callback("123", "wamid.recovered", "support:"+job.Args.Message, "wrong-recipient", "read")
	if stateOf(job) != "uncertain" {
		t.Fatal("foreign phone/recipient correlated")
	}
	callback("123", "wamid.recovered", "support:"+job.Args.Message, "919876543210", "read")
	callback("123", "wamid.recovered", "support:"+job.Args.Message, "919876543210", "sent")
	if stateOf(job) != "read" || posts != 1 {
		t.Fatal("callback did not reconcile monotonically")
	}
	for _, testCase := range []string{"server_error", "missing_id", "crash"} {
		scenario = testCase
		current := queue("recovery-" + testCase)
		before := posts
		if testCase == "crash" {
			if started, err := s.beginSend(ctx, current.Args, conversation, "123", "", secret); err != nil || !started {
				t.Fatal(err)
			}
		}
		if err := work(current); err != nil || stateOf(current) != "uncertain" {
			t.Fatal(testCase, err)
		}
		if testCase == "crash" && posts != before {
			t.Fatal("reclaimed intent repeated POST")
		}
		resolve := base + "/" + current.Args.Message + "/resolve"
		owner.request("POST", resolve, map[string]any{"outcome": "not_sent", "confirmed": false}, 400)
		owner.request("POST", "/api/v1/workspaces/"+other+"/conversations/"+conversation+"/messages/"+current.Args.Message+"/resolve", map[string]any{"outcome": "received", "confirmed": true}, 404)
		outcome := "not_sent"
		expected := "failed"
		if testCase == "crash" {
			outcome, expected = "received", "confirmed"
		}
		owner.request("POST", resolve, map[string]any{"outcome": outcome, "confirmed": true}, 204)
		owner.request("POST", resolve, map[string]any{"outcome": outcome, "confirmed": true}, 409)
		if stateOf(current) != expected {
			t.Fatal("manual outcome missing")
		}
	}
	scenario = "callback_first"
	current := queue("callback-before-response")
	if err := work(current); err != nil || stateOf(current) != "read" {
		t.Fatal("response failure overwrote callback", err)
	}
	scenario = "rejected"
	current = queue("definite-rejection")
	if err := work(current); err != nil || stateOf(current) != "failed" {
		t.Fatal("definite rejection not terminal", err)
	}
	scenario = "throttle"
	current = queue("definite-throttle")
	if err := work(current); err == nil || stateOf(current) != "retrying" {
		t.Fatal("definite throttle not retryable")
	}
	scenario = "success"
	current.Attempt = 2
	if err := work(current); err != nil || stateOf(current) != "sent" {
		t.Fatal("throttled retry not sent", err)
	}
}
