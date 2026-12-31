package support

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

func TestPaymentAlert(t *testing.T) {
	ctx := context.Background()
	pool := database(t)
	smtp, mails := smtpCapture(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0", SMTP: smtp}
	s.Mailer = &identity.Mailer{Addr: smtp, From: "support@example.test", Mode: "none", Local: true}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("payment-owner@example.test")
	admin := &testClient{t: t, url: server.URL}
	admin.login("payment-admin@example.test")
	agent := &testClient{t: t, url: server.URL}
	agent.login("payment-agent@example.test")
	wid, other := owner.workspace("Payment"), owner.workspace("Other")
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	for _, role := range []string{"admin", "agent"} {
		exec(`INSERT INTO workspace_members(workspace_id,email,user_id,role) SELECT $1,email,id,$2 FROM users WHERE email=$3`,
			wid, role, "payment-"+role+"@example.test")
	}
	secret, _ := s.seal([]byte("payment-token"))
	exec(`INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status)
		VALUES($1,'live','123','456',$3,'connected'),($2,'live','999','888',$3,'connected')`, wid, other, secret)
	var chat string
	if err := pool.QueryRow(ctx, `WITH p AS (INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'919876543210','Customer') RETURNING id)
		INSERT INTO conversations(workspace_id,contact_id,last_inbound) SELECT $1,id,now() FROM p RETURNING id`, wid).Scan(&chat); err != nil {
		t.Fatal(err)
	}
	base := "/api/v1/workspaces/" + wid
	blocked := func(c *testClient, workspace string) any {
		t.Helper()
		var out map[string]any
		if err := json.Unmarshal(c.request("GET", "/api/v1/workspaces/"+workspace+"/connection", nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		return out["payment_blocked"]
	}
	want := func(step string, open bool) {
		t.Helper()
		if blocked(owner, wid) != open || blocked(admin, wid) != open {
			t.Fatalf("%s: alert open is not %v", step, open)
		}
		if blocked(agent, wid) != nil || blocked(owner, other) != false {
			t.Fatalf("%s: alert reached an agent or another workspace", step)
		}
	}
	jobs := func() []paymentAlertEmailArgs {
		t.Helper()
		rows, err := pool.Query(ctx, `SELECT args FROM river_job WHERE kind='payment_alert_email' ORDER BY id`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		out := []paymentAlertEmailArgs{}
		for rows.Next() {
			var raw []byte
			var args paymentAlertEmailArgs
			if err = rows.Scan(&raw); err != nil {
				t.Fatal(err)
			}
			if err = json.Unmarshal(raw, &args); err != nil {
				t.Fatal(err)
			}
			out = append(out, args)
		}
		return out
	}
	// sent stores a message that left now, as the send worker does.
	sent := func(provider, template string) {
		t.Helper()
		exec(`INSERT INTO messages(workspace_id,conversation_id,direction,body,state,provider_id,template_name,send_started_at,send_phone_id,client_key)
			VALUES($1,$2,'outbound','Hello','sent',$3,$4,now(),'123',$3)`, wid, chat, provider, template)
	}
	report := func(provider, state string, codes ...int) {
		t.Helper()
		problems := []any{}
		for _, code := range codes {
			problems = append(problems, map[string]int{"code": code})
		}
		payload := envelop(map[string]any{"metadata": map[string]string{"phone_number_id": "123"},
			"statuses": []any{map[string]any{"id": provider, "status": state, "errors": problems}}})
		var event string
		if err := pool.QueryRow(ctx, `INSERT INTO webhook_events(digest,payload) VALUES(gen_random_uuid()::text,$1) RETURNING id`, payload).Scan(&event); err != nil {
			t.Fatal(err)
		}
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
	}
	failure := func(provider string) (text string) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT failure FROM messages WHERE workspace_id=$1 AND provider_id=$2`, wid, provider).Scan(&text); err != nil {
			t.Fatal(err)
		}
		return text
	}

	// Another failure is not a payment problem.
	sent("w.other", "offer")
	report("w.other", "failed", 131026)
	want("other failure", false)
	if failure("w.other") != "Meta reported a failed delivery" {
		t.Fatal(failure("w.other"))
	}

	// Two refusals in a row, one of them reported twice, open one alert.
	sent("w.1", "offer")
	sent("w.2", "offer")
	sent("w.early", "offer")
	report("w.1", "failed", 131000, paymentProblem)
	report("w.2", "failed", paymentProblem)
	report("w.2", "failed", paymentProblem)
	want("refused", true)
	if failure("w.1") != paymentFailure {
		t.Fatal(failure("w.1"))
	}
	first := jobs()
	if len(first) != 2 {
		t.Fatalf("queued %d emails, want one each for the owner and the admin", len(first))
	}

	// The admin loses the role before the email leaves, so only the owner gets it.
	exec(`UPDATE workspace_members SET role='agent' WHERE workspace_id=$1 AND email='payment-admin@example.test'`, wid)
	mail := func(args paymentAlertEmailArgs) {
		t.Helper()
		if err := (&paymentAlertEmailWorker{s: s}).Work(ctx, &river.Job[paymentAlertEmailArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: args}); err != nil {
			t.Fatal(err)
		}
	}
	for _, args := range first {
		mail(args)
	}
	exec(`UPDATE workspace_members SET role='admin' WHERE workspace_id=$1 AND email='payment-admin@example.test'`, wid)
	if len(mails) != 1 {
		t.Fatalf("sent %d emails, want 1", len(mails))
	}
	raw := <-mails
	text := capturedPlainText(t, raw)
	for _, part := range []string{"Meta is blocking messages for Payment", "asset_id=456", "Relay never asks for payment details"} {
		if !strings.Contains(text, part) {
			t.Fatalf("email lacks %q: %s", part, text)
		}
	}
	if !strings.Contains(raw, "payment-owner@example.test") {
		t.Fatal("email did not go to the owner")
	}

	// A free reply, or a template sent before the block, proves nothing.
	sent("w.reply", "")
	report("w.reply", "delivered")
	report("w.early", "delivered")
	want("free reply", true)
	sent("w.works", "offer")
	report("w.works", "delivered")
	want("template arrived", false)

	// A late report of an old message does not reopen the alert.
	sent("w.late", "offer")
	exec(`UPDATE messages SET send_started_at=now()-interval '1 hour' WHERE provider_id='w.late'`)
	report("w.late", "failed", paymentProblem)
	want("late report", false)

	// Meta can also refuse the send itself.
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 400, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(`{"error":{"code":131042}}`))}, nil
	})}
	var out map[string]string
	if err := json.Unmarshal(owner.request("POST", base+"/conversations/"+chat+"/messages", map[string]any{"body": "Reply", "client_key": "payment-refused-1"}, 201), &out); err != nil {
		t.Fatal(err)
	}
	job := &river.Job[SendArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: SendArgs{Workspace: wid, Message: out["id"]}}
	if err := (&sendWorker{s: s}).Work(ctx, job); err != nil {
		t.Fatal(err)
	}
	want("send refused", true)
	var state, reason string
	if err := pool.QueryRow(ctx, `SELECT state,failure FROM messages WHERE id=$1`, out["id"]).Scan(&state, &reason); err != nil || state != "failed" || reason != paymentFailure {
		t.Fatal(state, reason, err)
	}
	second := jobs()
	if len(second) != 4 {
		t.Fatalf("a new block queued %d emails, want 2 more", len(second)-len(first))
	}

	// Only an owner or admin of this workspace can clear it.
	agent.request("DELETE", base+"/payment-alert", nil, 403)
	agent.request("DELETE", "/api/v1/workspaces/"+other+"/payment-alert", nil, 403)
	owner.request("DELETE", "/api/v1/workspaces/"+other+"/payment-alert", nil, 204)
	want("not cleared", true)
	admin.request("DELETE", base+"/payment-alert", nil, 204)
	admin.request("DELETE", base+"/payment-alert", nil, 204)
	want("cleared", false)
	mail(second[3])
	if len(mails) != 0 {
		t.Fatal("emailed after the alert was cleared")
	}

	// Moving to another WhatsApp account hides the old account's alert.
	sent("w.again", "offer")
	report("w.again", "failed", paymentProblem)
	want("blocked again", true)
	exec(`UPDATE connections SET waba_id='457',phone_id='124' WHERE workspace_id=$1`, wid)
	want("other account", false)
}

func TestMetaBillingURL(t *testing.T) {
	for waba, want := range map[string]string{
		"456":      "https://business.facebook.com/billing_hub/accounts/details/?account_type=whatsapp-business-account&asset_id=456",
		"":         "https://business.facebook.com/billing_hub/accounts/",
		"4&next=x": "https://business.facebook.com/billing_hub/accounts/",
	} {
		if got := metaBillingURL(waba); got != want {
			t.Errorf("metaBillingURL(%q) = %q, want %q", waba, got, want)
		}
	}
}
