package support

import (
	"bytes"
	"context"
	"crypto/hmac"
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

func TestInboundMediaHTTPContract(t *testing.T) {
	data := []byte("%PDF-1.4\nacceptance fixture")
	sum := sha256.Sum256(data)
	for _, scenario := range []string{"success", "string_size", "wrong_phone", "untrusted_url", "http_url", "userinfo", "oversized_metadata", "oversized_body", "wrong_id", "wrong_type", "bad_checksum", "webhook_checksum", "expired", "rate_limit", "expired_url", "redirect", "network"} {
		t.Run(scenario, func(t *testing.T) {
			calls := 0
			source := mediaSource{ID: "123", MIME: "application/pdf", SHA256: hex.EncodeToString(sum[:])}
			if scenario == "webhook_checksum" {
				source.SHA256 = strings.Repeat("0", 64)
			}
			s := &Server{GraphVersion: "v24.0"}
			s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.Header.Get("Authorization") != "Bearer sensitive-token" {
					t.Fatal("missing authorization")
				}
				status := 200
				body, ct := data, "application/pdf"
				if r.URL.Host == "graph.facebook.com" {
					if r.URL.Path != "/v24.0/123" || r.URL.Query().Get("phone_number_id") != "456" {
						t.Fatal("lookup not scoped to phone")
					}
					meta := map[string]any{"id": "123", "url": "https://lookaside.fbsbx.com/whatsapp_business/attachments/?hash=private-signed-url", "mime_type": ct, "file_size": len(data), "sha256": hex.EncodeToString(sum[:])}
					switch scenario {
					case "string_size":
						sizeJSON, _ := json.Marshal(len(data))
						meta["file_size"] = string(sizeJSON)
					case "wrong_phone":
						status = 400
					case "untrusted_url":
						meta["url"] = "https://127.0.0.1/private"
					case "http_url":
						meta["url"] = "http://lookaside.fbsbx.com/whatsapp_business/attachments/"
					case "userinfo":
						meta["url"] = "https://user@lookaside.fbsbx.com/whatsapp_business/attachments/"
					case "oversized_metadata":
						meta["file_size"] = maxAttachment + 1
					case "wrong_id":
						meta["id"] = "999"
					case "bad_checksum":
						meta["sha256"] = strings.Repeat("0", 64)
					case "expired":
						status = 401
					case "rate_limit":
						status = 429
					}
					body, _ = json.Marshal(meta)
					ct = "application/json"
				} else {
					if r.URL.Host != "lookaside.fbsbx.com" || calls != 2 {
						t.Fatal("credential sent to unexpected destination")
					}
					switch scenario {
					case "oversized_body":
						body = bytes.Repeat([]byte("x"), maxAttachment+1)
					case "wrong_type":
						body = []byte("<html>not a PDF</html>")
					case "expired_url":
						status = 404
					case "redirect":
						status = 302
					case "network":
						return nil, errors.New("private-signed-url sensitive-token")
					}
				}
				return &http.Response{StatusCode: status, Header: http.Header{"Content-Type": {ct}, "Location": {"https://evil.invalid/private"}}, Body: io.NopCloser(bytes.NewReader(body)), ContentLength: -1}, nil
			})}
			got, ct, err := s.downloadInbound(context.Background(), source, "456", "sensitive-token")
			if scenario == "success" || scenario == "string_size" {
				if err != nil || !bytes.Equal(got, data) || ct != "application/pdf" || calls != 2 {
					t.Fatalf("download: %s %v calls=%d", ct, err, calls)
				}
				return
			}
			if err == nil {
				t.Fatal("invalid response accepted")
			}
			if strings.Contains(err.Error(), "sensitive-token") || strings.Contains(err.Error(), "private-signed-url") {
				t.Fatal("provider secrets leaked")
			}
			var ae attachmentError
			if !errors.As(err, &ae) {
				t.Fatal("unclassified error")
			}
			if (scenario == "rate_limit" || scenario == "network" || scenario == "expired_url") && ae.permanent {
				t.Fatal("transient failure not retryable")
			}
			if calls > 2 {
				t.Fatal("redirect followed")
			}
		})
	}
}

func TestInboundMediaDurabilityIsolationAndRetry(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0", AppSecret: "test-webhook-secret"}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("media-owner@example.test")
	wid := owner.workspace("Media workspace")
	other := owner.workspace("Other workspace")
	secret, _ := s.seal([]byte("test-provider-token"))
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status) VALUES($1,'live','456','789',$2,'connected')`, wid, secret); err != nil {
		t.Fatal(err)
	}
	data := []byte("%PDF-1.4\nattachment")
	sum := sha256.Sum256(data)
	calls, reject := 0, 0
	disconnectOnDownload := false
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		status, ct, body := 200, "application/pdf", data
		if r.URL.Host == "graph.facebook.com" {
			if reject != 0 {
				status = reject
			}
			ct = "application/json"
			body, _ = json.Marshal(map[string]any{"id": "123", "url": "https://lookaside.fbsbx.com/whatsapp_business/attachments/?hash=private", "mime_type": "application/pdf", "file_size": len(data), "sha256": hex.EncodeToString(sum[:])})
		} else if disconnectOnDownload {
			if _, err := pool.Exec(ctx, `UPDATE connections SET status='disconnected' WHERE workspace_id=$1`, wid); err != nil {
				t.Fatal(err)
			}
		}
		return &http.Response{StatusCode: status, Header: http.Header{"Content-Type": {ct}}, Body: io.NopCloser(bytes.NewReader(body))}, nil
	})}
	payload := envelop(map[string]any{"metadata": map[string]string{"phone_number_id": "456"}, "messages": []any{map[string]any{"id": "wamid.inbound.pdf", "from": "919876543210", "type": "document", "document": mediaSource{ID: "123", MIME: "application/pdf", Caption: "Customer invoice", SHA256: hex.EncodeToString(sum[:])}}}})
	mac := hmac.New(sha256.New, []byte(s.AppSecret))
	mac.Write(payload)
	post := func() {
		r := httptest.NewRequest("POST", "/webhooks/meta", bytes.NewReader(payload))
		r.Header.Set("X-Hub-Signature-256", "sha256="+hex.EncodeToString(mac.Sum(nil)))
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	post()
	if calls != 0 {
		t.Fatal("webhook performed synchronous media HTTP calls")
	}
	var event string
	if err := pool.QueryRow(ctx, `SELECT id FROM webhook_events`).Scan(&event); err != nil {
		t.Fatal(err)
	}
	if err := s.processEvent(ctx, event); err != nil {
		t.Fatal(err)
	}
	var message, conversation, state string
	if err := pool.QueryRow(ctx, `SELECT id,conversation_id,media_state FROM messages WHERE workspace_id=$1`, wid).Scan(&message, &conversation, &state); err != nil || state != "pending" {
		t.Fatal(err, state)
	}
	base := "/api/v1/workspaces/" + wid + "/conversations/" + conversation
	retry := base + "/messages/" + message + "/media/retry"
	if strings.Contains(string(owner.request("GET", base+"/messages", nil, 200)), "media_source") {
		t.Fatal("private provider metadata exposed")
	}
	post()
	if err := s.processEvent(ctx, event); err != nil {
		t.Fatal(err)
	}
	var count int
	pool.QueryRow(ctx, `SELECT count(*) FROM river_job WHERE kind='support_media'`).Scan(&count)
	if count != 1 {
		t.Fatal("duplicate media job", count)
	}
	owner.request("POST", retry, nil, 409)
	worker := &mediaWorker{s: s}
	job := &river.Job[MediaArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: MediaArgs{Workspace: wid, Message: message}}
	reject = 401
	if err := worker.Work(ctx, job); err != nil {
		t.Fatal(err)
	}
	pool.QueryRow(ctx, `SELECT media_state FROM messages WHERE id=$1`, message).Scan(&state)
	if state != "failed" {
		t.Fatal(state)
	}
	owner.request("POST", "/api/v1/workspaces/"+other+"/conversations/"+conversation+"/messages/"+message+"/media/retry", nil, 404)
	_, _ = pool.Exec(ctx, `UPDATE connections SET status='disconnected' WHERE workspace_id=$1`, wid)
	owner.request("POST", retry, nil, 409)
	_, _ = pool.Exec(ctx, `UPDATE connections SET status='connected' WHERE workspace_id=$1`, wid)
	owner.request("POST", retry, nil, 202)
	reject = 429
	if err := worker.Work(ctx, job); err == nil {
		t.Fatal("transient failure was not retried")
	}
	pool.QueryRow(ctx, `SELECT media_state FROM messages WHERE id=$1`, message).Scan(&state)
	if state != "pending" {
		t.Fatal("transient error was terminal", state)
	}
	job.Attempt = 4
	if err := worker.Work(ctx, job); err != nil {
		t.Fatal(err)
	}
	pool.QueryRow(ctx, `SELECT media_state FROM messages WHERE id=$1`, message).Scan(&state)
	if state != "failed" {
		t.Fatal("retry limit not exposed", state)
	}
	owner.request("POST", retry, nil, 202)
	reject = 0
	job.Attempt = 1
	// A fresh worker object models recovery after restart using saved job arguments.
	if err := (&mediaWorker{s: s}).Work(ctx, job); err != nil {
		t.Fatal(err)
	}
	var mediaID string
	pool.QueryRow(ctx, `SELECT media_state,media_id FROM messages WHERE workspace_id=$1 AND id=$2`, wid, message).Scan(&state, &mediaID)
	if state != "ready" || mediaID == "" {
		t.Fatal(state, mediaID)
	}
	if got := owner.request("GET", "/api/v1/workspaces/"+wid+"/media/"+mediaID, nil, 200); !bytes.Equal(got, data) {
		t.Fatal("attachment mismatch")
	}
	owner.request("GET", "/api/v1/workspaces/"+other+"/media/"+mediaID, nil, 404)
	before := calls
	if err := worker.Work(ctx, job); err != nil || calls != before {
		t.Fatal("completed download replayed", err)
	}
	pool.QueryRow(ctx, `SELECT count(*) FROM media WHERE workspace_id=$1`, wid).Scan(&count)
	if count != 1 {
		t.Fatal("duplicate media blobs", count)
	}
	owner.request("POST", retry, nil, 409)
	(&testClient{t: t, url: server.URL}).request("POST", retry, nil, 401)
	// A disconnect during HTTP must prevent storing the downloaded bytes, even
	// on the final attempt. Existing tenant blobs remain unchanged.
	if _, err := pool.Exec(ctx, `UPDATE messages SET media_state='pending',media_id=NULL WHERE workspace_id=$1 AND id=$2`, wid, message); err != nil {
		t.Fatal(err)
	}
	disconnectOnDownload = true
	job.Attempt = 4
	if err := worker.Work(ctx, job); err != nil {
		t.Fatal(err)
	}
	pool.QueryRow(ctx, `SELECT media_state FROM messages WHERE id=$1`, message).Scan(&state)
	if state != "failed" {
		t.Fatal("disconnect left attachment pending or stored", state)
	}
	pool.QueryRow(ctx, `SELECT count(*) FROM media WHERE workspace_id=$1`, wid).Scan(&count)
	if count != 1 {
		t.Fatal("persisted bytes after disconnect")
	}
	// Unsupported formats keep the customer's message visible without running
	// a credential-bearing download or blocking other webhook messages.
	_, _ = pool.Exec(ctx, `UPDATE connections SET status='connected' WHERE workspace_id=$1`, wid)
	unsupported := envelop(map[string]any{"metadata": map[string]string{"phone_number_id": "456"}, "messages": []any{map[string]any{"id": "wamid.program.unsupported", "from": "919876543210", "type": "document", "document": mediaSource{ID: "321", MIME: "application/x-msdownload"}}}})
	before = calls
	if err := s.ingest(ctx, unsupported); err != nil {
		t.Fatal(err)
	}
	unsupportedHash := sha256.Sum256(unsupported)
	if err := pool.QueryRow(ctx, `SELECT id FROM webhook_events WHERE digest=$1`, hex.EncodeToString(unsupportedHash[:])).Scan(&event); err != nil {
		t.Fatal(err)
	}
	if err := s.processEvent(ctx, event); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT media_state FROM messages WHERE provider_id='wamid.program.unsupported'`).Scan(&state); err != nil || state != "unsupported" || calls != before {
		t.Fatal("unsupported format downloaded or hidden", err, state)
	}
}
