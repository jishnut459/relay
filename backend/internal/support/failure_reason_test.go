package support

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

func TestFailureReason(t *testing.T) {
	for code, want := range map[int]string{
		0:              "Meta reported a failed delivery",
		999999:         "Meta reported a failed delivery (code 999999)",
		paymentProblem: paymentFailure,
		131047:         failureReasons[131047],
	} {
		if got := failureReason(code, "Meta reported a failed delivery"); got != want {
			t.Errorf("code %d: %q, want %q", code, got, want)
		}
	}
	// The chat adds its own advice to text that is not a full sentence.
	for code, reason := range failureReasons {
		if !strings.HasSuffix(reason, ".") {
			t.Errorf("code %d does not end as a sentence: %q", code, reason)
		}
	}
}

func TestSimulateFailure(t *testing.T) {
	for body, want := range map[string]int{"[fail] x": 0, "x [fail:131026]": 131026} {
		if got, ok := simulateFailure(body); !ok || got.code != want || got.status != 400 {
			t.Errorf("%q: %v %v", body, got, ok)
		}
	}
	if _, ok := simulateFailure("[fail:abc] fail"); ok {
		t.Error("simulated a failure nobody asked for")
	}
}

// Meta can refuse a message at once, or accept it and report a failure later.
func TestFailureReasonsReachTheMessage(t *testing.T) {
	ctx := context.Background()
	pool := database(t)
	s := &Server{Pool: pool, Local: true}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	add := func(phoneID, mode string) (workspace, chat string) {
		t.Helper()
		if err := pool.QueryRow(ctx, `INSERT INTO workspaces(name) VALUES('Reasons') RETURNING id`).Scan(&workspace); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status) VALUES($1,$2,$3,'w'||$3::text,'','connected')`, workspace, mode, phoneID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `WITH p AS (INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'919876543210','Customer') RETURNING id)
			INSERT INTO conversations(workspace_id,contact_id,last_inbound) SELECT $1,id,now() FROM p RETURNING id`, workspace).Scan(&chat); err != nil {
			t.Fatal(err)
		}
		return workspace, chat
	}
	message := func(workspace, chat, key, body, state string, provider any) (id string) {
		t.Helper()
		if err := pool.QueryRow(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,body,state,provider_id,client_key)
			VALUES($1,$2,'outbound',$3,$4,$5,$6) RETURNING id`, workspace, chat, body, state, provider, key).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	want := func(id, state, failure string) {
		t.Helper()
		var gotState, got string
		if err := pool.QueryRow(ctx, `SELECT state,failure FROM messages WHERE id=$1`, id).Scan(&gotState, &got); err != nil {
			t.Fatal(err)
		}
		if gotState != state || got != failure {
			t.Fatalf("message is %s %q, want %s %q", gotState, got, state, failure)
		}
	}
	report := func(phoneID, provider, state string, code int) {
		t.Helper()
		payload, _ := json.Marshal(map[string]any{"object": "whatsapp_business_account", "entry": []any{map[string]any{"id": "w" + phoneID, "changes": []any{map[string]any{
			"field": "messages", "value": map[string]any{"metadata": map[string]string{"phone_number_id": phoneID},
				"statuses": []any{map[string]any{"id": provider, "status": state, "errors": []any{map[string]int{"code": code}}}}}}}}}})
		var event string
		if err := pool.QueryRow(ctx, `INSERT INTO webhook_events(digest,payload) VALUES(gen_random_uuid()::text,$1) RETURNING id`, payload).Scan(&event); err != nil {
			t.Fatal(err)
		}
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
	}

	live, chat := add("123", "live")
	known := message(live, chat, "known", "Hello", "sent", "w.known")
	report("123", "w.known", "failed", 131049)
	want(known, "failed", failureReasons[131049])
	unknown := message(live, chat, "unknown", "Hello", "sent", "w.unknown")
	report("123", "w.unknown", "failed", 999999)
	want(unknown, "failed", "Meta reported a failed delivery (code 999999)")
	// A later delivery removes the reason.
	report("123", "w.known", "delivered", 0)
	want(known, "delivered", "")

	// Another workspace's number cannot fail this workspace's message.
	add("999", "live")
	mine := message(live, chat, "mine", "Hello", "sent", "w.mine")
	report("999", "w.mine", "failed", 131026)
	want(mine, "sent", "")

	fake, chat := add("555", "fake")
	for body, failure := range map[string]string{
		"[fail:131026]": failureReasons[131026],
		"[fail:999999]": "Meta returned HTTP 400 (code 999999)",
		"[fail]":        "Meta returned HTTP 400",
	} {
		id := message(fake, chat, body, body, "queued", nil)
		job := &river.Job[SendArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: SendArgs{Workspace: fake, Message: id}}
		if err := (&sendWorker{s: s}).Work(ctx, job); err != nil {
			t.Fatal(err)
		}
		want(id, "failed", failure)
	}
}
