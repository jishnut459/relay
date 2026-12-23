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
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestEmbeddedSignupAttemptsAndRecovery(t *testing.T) {
	ctx := context.Background()
	pool := database(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, Origin: "https://relay.example.test",
		GraphVersion: "v24.0", AppSecret: "mock-app-secret", VerifyToken: "mock-verify-token",
		MetaAppID: "101", MetaSignupConfigID: "102"}

	var mu sync.Mutex
	exchanges, subscriptions, registrations := 0, 0, 0
	var sentMessages int
	var callbackData string
	subscribed, registered := false, false
	firstRegistrationCheck := true
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		mu.Lock()
		defer mu.Unlock()
		var reply string
		status := 200
		if r.URL.Host != "graph.facebook.com" {
			t.Error("unexpected provider host")
		}
		switch r.Method + " " + r.URL.Path {
		case "GET /v24.0/oauth/access_token":
			exchanges++
			q := r.URL.Query()
			if q.Get("client_id") != "101" || q.Get("client_secret") != "mock-app-secret" ||
				r.Header.Get("Authorization") != "" {
				t.Error("invalid server-side code exchange")
			}
			if q.Get("code") == "bad-code" {
				status, reply = 400, `{"error":{"message":"bad-code"}}`
			} else {
				reply = `{"access_token":"mock-customer-business-token","token_type":"bearer"}`
			}
		case "GET /v24.0/debug_token":
			if r.URL.Query().Get("input_token") != "mock-customer-business-token" ||
				r.Header.Get("Authorization") != "Bearer 101|mock-app-secret" {
				t.Error("incorrect token inspection credentials")
			}
			reply = `{"data":{"app_id":"101","is_valid":true,"granular_scopes":[
				{"scope":"whatsapp_business_management","target_ids":["201","202"]},
				{"scope":"whatsapp_business_messaging","target_ids":["201"]}
			]}}`
		case "GET /v24.0/201/phone_numbers":
			reply = `{"data":[{"id":"301","display_phone_number":"+1 202-555-0199"},{"id":"302","display_phone_number":"+1 202-555-0299"}]}`
		case "GET /v24.0/302":
			reply = `{"id":"302","status":"PENDING","platform_type":"NOT_APPLICABLE","is_on_biz_app":false}`
		case "GET /v24.0/301":
			reply = `{"id":"301","status":"PENDING","platform_type":"NOT_APPLICABLE"}`
			if registered {
				if firstRegistrationCheck {
					firstRegistrationCheck = false
				} else {
					reply = `{"id":"301","status":"CONNECTED","platform_type":"CLOUD_API"}`
				}
			}
		case "GET /v24.0/201/subscribed_apps":
			reply = `{"data":[{"whatsapp_business_api_data":{"id":"999"}}]}`
			if subscribed {
				reply = `{"data":[{"whatsapp_business_api_data":{"id":"101"}}]}`
			}
		case "POST /v24.0/201/subscribed_apps":
			subscriptions++
			subscribed = true
			return nil, errors.New("interrupted subscription after provider accepted it")
		case "POST /v24.0/301/register":
			registrations++
			body, _ := io.ReadAll(r.Body)
			if string(body) != `{"messaging_product":"whatsapp","pin":"012345"}` {
				t.Error("unexpected registration payload")
			}
			registered = true
			return nil, errors.New("interrupted registration after provider accepted it")
		case "POST /v24.0/301/messages":
			var send struct {
				Product string `json:"messaging_product"`
				To      string `json:"to"`
				Type    string `json:"type"`
				Opaque  string `json:"biz_opaque_callback_data"`
				Text    struct{ Body string }
			}
			if err := json.NewDecoder(r.Body).Decode(&send); err != nil || send.Product != "whatsapp" ||
				send.To != "12025550123" || send.Type != "text" || send.Text.Body != "First reply" {
				t.Errorf("unexpected first reply request: %+v (%v)", send, err)
			}
			sentMessages++
			callbackData = send.Opaque
			reply = `{"messaging_product":"whatsapp","contacts":[{"input":"12025550123","wa_id":"12025550123"}],"messages":[{"id":"wamid.first-reply"}]}`
		default:
			t.Errorf("unexpected provider operation: %s %s", r.Method, r.URL.Path)
			status, reply = 500, `{}`
		}
		if r.URL.Path != "/v24.0/debug_token" && r.URL.Path != "/v24.0/oauth/access_token" &&
			r.Header.Get("Authorization") != "Bearer mock-customer-business-token" {
			t.Error("missing customer token")
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(reply)), Header: make(http.Header)}, nil
	})}
	if err := s.Queue(ctx, true); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		stop, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		if err := s.Jobs.Stop(stop); err != nil {
			t.Error(err)
		}
	})

	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("signup-owner@example.test")
	workspace := owner.workspace("Live signup")
	base := "/api/v1/workspaces/" + workspace + "/connection/signup"
	anonymous := &testClient{t: t, url: server.URL}
	anonymous.request("GET", base, nil, 401)
	agent := &testClient{t: t, url: server.URL}
	agent.login("signup-agent@example.test")
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role)
		SELECT $1,id,email,'agent' FROM users WHERE email='signup-agent@example.test'`, workspace); err != nil {
		t.Fatal(err)
	}
	agent.request("GET", base, nil, 403)
	agent.request("POST", base, nil, 403)
	otherSession := &testClient{t: t, url: server.URL}
	otherSession.request("POST", "/api/v1/auth/login", map[string]string{"email": "signup-owner@example.test", "password": "Qa7-correct-horse-battery-staple"}, 204)

	read := func(payload []byte) signupAttempt {
		t.Helper()
		var a signupAttempt
		if err := json.Unmarshal(payload, &a); err != nil || !uuid(a.ID) {
			t.Fatalf("invalid attempt response: %s", payload)
		}
		if strings.Contains(string(payload), "mock-") || strings.Contains(string(payload), "012345") {
			t.Fatal("signup response leaked secret data")
		}
		return a
	}

	start := func() string { return read(owner.request("POST", base, nil, 201)).ID }
	attempt := start()
	path := base + "/" + attempt
	owner.request("POST", base+"/invalid/return", map[string]string{"code": "first-code"}, 404)
	otherSession.request("POST", path+"/return", map[string]string{"code": "first-code"}, 404)
	otherSession.request("POST", path+"/complete", map[string]string{}, 404)
	agent.request("POST", path+"/complete", map[string]string{}, 403)
	otherWorkspace := owner.workspace("Another workspace")
	owner.request("POST", "/api/v1/workspaces/"+otherWorkspace+"/connection/signup/"+attempt+"/return", map[string]string{"code": "first-code"}, 404)
	if body := otherSession.request("GET", base, nil, 200); strings.Contains(string(body), attempt) {
		t.Fatal("different session can read attempt")
	}

	if _, err := pool.Exec(ctx, `UPDATE embedded_signup_attempts SET expires_at=now()-interval '1 minute' WHERE id=$1`, attempt); err != nil {
		t.Fatal(err)
	}
	owner.request("POST", path+"/return", map[string]string{"code": "first-code"}, 410)
	path = base + "/" + start()
	if a := read(owner.request("POST", path+"/return", map[string]bool{"cancel": true}, 200)); a.State != "cancelled" {
		t.Fatal(a.State)
	}
	path = base + "/" + start()
	if out := owner.request("POST", path+"/return", map[string]string{"code": "bad-code"}, 422); strings.Contains(string(out), "bad-code") {
		t.Fatal("raw provider failure leaked")
	}

	// Browser IDs must match both the new token grant and the account's phone list.
	for _, pair := range []map[string]string{
		{"waba_id": "202", "phone_id": "301"}, {"waba_id": "201", "phone_id": "999"},
	} {
		path = base + "/" + start()
		owner.request("POST", path+"/return", pair, 200)
		owner.request("POST", path+"/return", map[string]string{"code": "first-code"}, 200)
		owner.request("POST", path+"/complete", map[string]string{"pin": "012345"}, 422)
	}

	oldSecret, _ := s.seal([]byte("existing-working-token"))
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status)
		VALUES($1,'live','300','200',$2,'connected')`, workspace, oldSecret); err != nil {
		t.Fatal(err)
	}
	path = base + "/" + start()
	if a := read(owner.request("POST", path+"/return", map[string]string{"code": "first-code"}, 200)); a.State != "waiting" {
		t.Fatal("code alone completed signup")
	}
	assets := map[string]string{"waba_id": "201", "phone_id": "301"}
	if a := read(owner.request("POST", path+"/return", assets, 200)); a.State != "pending" {
		t.Fatal(a.State)
	}
	owner.request("POST", path+"/return", map[string]string{"waba_id": "201", "phone_id": "999"}, 409)
	owner.request("POST", path+"/return", map[string]string{"code": "first-code"}, 200)
	owner.request("POST", path+"/complete", map[string]string{"pin": "1234"}, 400)
	var pending []byte
	if err := pool.QueryRow(ctx, `SELECT secret FROM embedded_signup_attempts WHERE workspace_id=$1`, workspace).Scan(&pending); err != nil {
		t.Fatal(err)
	}
	plain, err := s.unseal(pending)
	if err != nil || string(plain) != "mock-customer-business-token" || strings.Contains(string(pending), "mock-customer") {
		t.Fatal("pending token was not encrypted")
	}
	for range 2 {
		owner.request("POST", path+"/complete", map[string]string{"pin": "012345"}, 503)
		var secret []byte
		if err = pool.QueryRow(ctx, `SELECT secret FROM connections WHERE workspace_id=$1`, workspace).Scan(&secret); err != nil || string(secret) != string(oldSecret) {
			t.Fatal("failed replacement disturbed existing connection")
		}
	}
	var complete sync.WaitGroup
	owner.request("POST", path+"/complete", map[string]string{}, 409)
	if out := owner.request("GET", base, nil, 200); !strings.Contains(string(out), "retry_registration") {
		t.Fatal("uncertain registration was lost after a pending provider response")
	}
	for range 2 {
		complete.Go(func() {
			if a := read(owner.request("POST", path+"/complete", map[string]string{}, 200)); a.State != "connected" {
				t.Error(a.State)
			}
		})
	}
	complete.Wait()
	mu.Lock()
	if exchanges != 4 || subscriptions != 1 || registrations != 1 {
		t.Errorf("provider operations replayed: exchange=%d subscribe=%d register=%d", exchanges, subscriptions, registrations)
	}
	mu.Unlock()
	var phone string
	if err = pool.QueryRow(ctx, `SELECT c.phone_id,a.secret FROM connections c JOIN embedded_signup_attempts a USING(workspace_id)
		WHERE c.workspace_id=$1`, workspace).Scan(&phone, &pending); err != nil || phone != "301" || pending != nil {
		t.Fatal("connection was not promoted with pending credential cleared", err)
	}
	otherBase := "/api/v1/workspaces/" + otherWorkspace + "/connection/signup"
	coexistWorkspace := owner.workspace("Coexistence selection")
	coexistBase := "/api/v1/workspaces/" + coexistWorkspace + "/connection/signup"
	owner.request("POST", coexistBase, map[string]string{"signup_type": "unsupported"}, 400)
	coexistAttempt := read(owner.request("POST", coexistBase, map[string]string{"signup_type": "v5"}, 201))
	if coexistAttempt.Type != "v5" {
		t.Fatalf("signup version did not persist in resumable response: %+v", coexistAttempt)
	}
	coexistReturn := coexistBase + "/" + coexistAttempt.ID + "/return"
	owner.request("POST", coexistReturn, map[string]any{"phone_id": "301", "messaging_account_ids": []string{"201"}}, 400)
	owner.request("POST", coexistReturn, map[string]any{"phone_id": "301", "waba_id": "201"}, 409)
	v5Assets := map[string]any{"phone_id": "301", "messaging_account_ids": []string{"202", "201"}, "is_on_biz_app": true}
	otherSession.request("POST", coexistReturn, v5Assets, 404)
	returned := read(owner.request("POST", coexistReturn, v5Assets, 200))
	if returned.Type != "coexistence" || returned.State != "waiting" {
		t.Fatalf("unexpected v5 assets-first result: %+v", returned)
	}
	v5Assets["is_on_biz_app"] = false
	owner.request("POST", coexistReturn, v5Assets, 409)

	dedicatedWorkspace := owner.workspace("Dedicated v5 selection")
	dedicatedBase := "/api/v1/workspaces/" + dedicatedWorkspace + "/connection/signup"
	dedicated := read(owner.request("POST", dedicatedBase, map[string]string{"signup_type": "v5"}, 201))
	dedicatedPath := dedicatedBase + "/" + dedicated.ID
	owner.request("POST", dedicatedPath+"/return", map[string]string{"code": "v5-dedicated-code"}, 200)
	preflight := map[string]any{"phone_id": "302", "messaging_account_ids": []string{"202", "201"}, "is_on_biz_app": false}
	owner.request("POST", dedicatedPath+"/return", preflight, 200)
	verified := read(owner.request("POST", dedicatedPath+"/complete", map[string]string{"pin": ""}, 200))
	if verified.State != "needs_pin" || verified.Version != "v5" || verified.Type != "dedicated" {
		t.Fatalf("the provider check should request the PIN for an unregistered dedicated number: %+v", verified)
	}
	// The PIN screen names the number, including after a reload.
	var reloaded signupProgress
	if err := json.Unmarshal(owner.request("GET", dedicatedBase, nil, 200), &reloaded); err != nil {
		t.Fatal(err)
	}
	if verified.DisplayPhone != "+1 202-555-0299" || reloaded.Attempt == nil || reloaded.Attempt.DisplayPhone != verified.DisplayPhone {
		t.Fatalf("the PIN step should name the verified number: %+v, %+v", verified, reloaded.Attempt)
	}
	mu.Lock()
	if registrations != 1 {
		t.Errorf("checking v5 signup registered the number before receiving a PIN: %d calls", registrations)
	}
	mu.Unlock()
	var storedType string
	if err = pool.QueryRow(ctx, `SELECT signup_type FROM embedded_signup_attempts WHERE id=$1`, coexistAttempt.ID).Scan(&storedType); err != nil || storedType != "coexistence" {
		t.Fatalf("signup type did not persist in storage: %q (%v)", storedType, err)
	}
	conflicting := read(owner.request("POST", otherBase, nil, 201)).ID
	owner.request("POST", otherBase+"/"+conflicting+"/return", map[string]string{
		"code": "another-code", "waba_id": "201", "phone_id": "301",
	}, 200)
	owner.request("POST", otherBase+"/"+conflicting+"/complete", map[string]string{"pin": "012345"}, 409)
	if _, err = pool.Exec(ctx, `UPDATE embedded_signup_attempts SET expires_at=now()-interval '1 minute' WHERE id=$1`, conflicting); err != nil {
		t.Fatal(err)
	}
	if err = s.pruneSignupAttempts(ctx); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, `SELECT secret FROM embedded_signup_attempts WHERE id=$1`, conflicting).Scan(&pending); err != nil || pending != nil {
		t.Fatal("expired attempt retained its token", err)
	}

	workspacePath := "/api/v1/workspaces/" + workspace
	progress := func() onboardingProgress {
		var out onboardingProgress
		if err := json.Unmarshal(owner.request("GET", workspacePath+"/onboarding", nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	if got := progress(); got.Local || !got.AccountConnected || got.FirstMessageReceived || got.FirstReplyDelivered {
		t.Fatal("connection advanced the wrong milestones", got)
	}
	var defaultTeam string
	if err := pool.QueryRow(ctx, `SELECT id FROM teams WHERE workspace_id=$1 AND is_default`, workspace).Scan(&defaultTeam); err != nil {
		t.Fatal(err)
	}
	owner.request("PUT", workspacePath+"/teams/"+defaultTeam+"/routing", map[string]string{"mode": routingQueue}, 200)
	challenge := "/webhooks/meta?hub.mode=subscribe&hub.challenge=42&hub.verify_token="
	if got := string(anonymous.request("GET", challenge+s.VerifyToken, nil, 200)); got != "42" {
		t.Fatalf("incorrect webhook challenge response: %q", got)
	}
	postWebhook := func(body []byte, signature string, wantStatus int) {
		t.Helper()
		req, err := http.NewRequest(http.MethodPost, server.URL+"/webhooks/meta", bytes.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Hub-Signature-256", signature)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != wantStatus {
			t.Fatalf("webhook status %d, want %d", res.StatusCode, wantStatus)
		}
	}
	sign := func(body []byte) string {
		mac := hmac.New(sha256.New, []byte(s.AppSecret))
		mac.Write(body)
		return "sha256=" + hex.EncodeToString(mac.Sum(nil))
	}
	metadata := map[string]string{"phone_number_id": "301", "display_phone_number": "12025550199"}
	inbound := envelop(map[string]any{
		"messaging_product": "whatsapp", "metadata": metadata,
		"messages": []any{map[string]any{
			"id": "wamid.first-inbound", "from": "12025550123", "type": "text",
			"timestamp": strconv.FormatInt(time.Now().Unix(), 10), "text": map[string]string{"body": "First inbound"},
		}},
	})
	postWebhook(inbound, "sha256=invalid", 401)
	for range 2 {
		postWebhook(inbound, sign(inbound), 200)
	}
	eventually(t, func() bool { return progress().FirstMessageReceived })
	inbox := progress()
	if inbox.FirstReplyDelivered || inbox.ConversationID == "" {
		t.Fatal("inbound advanced the wrong milestones", inbox)
	}
	conversation := "/conversations/" + inbox.ConversationID
	messages := workspacePath + conversation + "/messages"
	if got := owner.request("GET", messages, nil, 200); strings.Count(string(got), "First inbound") != 1 {
		t.Fatalf("expected one inbound after webhook replay: %s", got)
	}
	if got := owner.request("GET", workspacePath+conversation+"/audit", nil, 200); strings.Count(string(got), "team queue") != 1 {
		t.Fatalf("expected one routing decision after webhook replay: %s", got)
	}
	owner.request("GET", "/api/v1/workspaces/"+otherWorkspace+conversation+"/messages", nil, 404)

	var reply struct{ ID string }
	if err := json.Unmarshal(owner.request("POST", messages, map[string]string{"body": "First reply", "client_key": "first-reply-key"}, 201), &reply); err != nil || !uuid(reply.ID) {
		t.Fatal("missing queued reply ID", err)
	}
	eventually(t, func() bool { return progress().ReplyState == "sent" })
	if progress().FirstReplyDelivered {
		t.Fatal("Graph send acceptance counted as delivery")
	}
	mu.Lock()
	posts, opaque := sentMessages, callbackData
	mu.Unlock()
	if posts != 1 || opaque != "support:"+reply.ID {
		t.Fatalf("expected one correlated Graph reply, got %d posts with %q", posts, opaque)
	}
	delivery := envelop(map[string]any{
		"messaging_product": "whatsapp", "metadata": metadata,
		"statuses": []any{map[string]string{
			"id": "wamid.first-reply", "recipient_id": "12025550123", "status": "delivered", "biz_opaque_callback_data": opaque,
		}},
	})
	postWebhook(delivery, sign(delivery), 200)
	eventually(t, func() bool {
		got := progress()
		return got.FirstReplyDelivered && got.ReplyState == "delivered" && got.ConversationID == inbox.ConversationID
	})
	owner.request("DELETE", "/api/v1/workspaces/"+workspace+"/connection", nil, 204)
	owner.request("POST", path+"/complete", map[string]string{}, 404)
}
