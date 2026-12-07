package support

import (
	"context"
	"fmt"
	"testing"
)

func TestCoexistenceEventsUseTheAuthorizedConnection(t *testing.T) {
	ctx := context.Background()
	pool := database(t)
	s := &Server{Pool: pool}
	var workspace string
	if err := pool.QueryRow(ctx, `INSERT INTO workspaces(id,name) VALUES(gen_random_uuid(),'Coexistence')
		RETURNING id`).Scan(&workspace); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status,account_type,coexistence_history)
		VALUES($1,'live','301','201','','connected','coexistence','pending')`, workspace); err != nil {
		t.Fatal(err)
	}
	deliver := func(account, field, value string) {
		t.Helper()
		payload := fmt.Sprintf(`{"object":"whatsapp_business_account","entry":[{"id":%q,"changes":[{"field":%q,"value":%s}]}]}`, account, field, value)
		var event string
		if err := pool.QueryRow(ctx, `INSERT INTO webhook_events(digest,payload) VALUES(gen_random_uuid()::text,$1) RETURNING id`,
			payload).Scan(&event); err != nil {
			t.Fatal(err)
		}
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
	}
	echo := `{"metadata":{"phone_number_id":"301"},"message_echoes":[{"id":"app.echo","to":"12025550123",
		"timestamp":"1730000000","type":"text","text":{"body":"Reply from the app"}}]}`
	deliver("202", "smb_message_echoes", echo)
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE workspace_id=$1`, workspace).Scan(&count); err != nil || count != 0 {
		t.Fatalf("a different account wrote into this workspace: %d (%v)", count, err)
	}
	deliver("201", "smb_message_echoes", echo)
	deliver("201", "smb_message_echoes", echo)
	var direction, body string
	if err := pool.QueryRow(ctx, `SELECT direction,body FROM messages WHERE workspace_id=$1 AND provider_id='app.echo'`,
		workspace).Scan(&direction, &body); err != nil || direction != "outbound" || body != "Reply from the app" {
		t.Fatalf("app reply missing: %q %q (%v)", direction, body, err)
	}
	deliver("201", "history", `{"metadata":{"phone_number_id":"301","display_phone_number":"12025550199"},
		"history":[{"errors":[{"code":2593109}],"threads":[{"id":"12025550123","messages":[{"id":"declined",
		"from":"12025550123","timestamp":"1730000000","type":"text","text":{"body":"Hidden"}}]}]}]}`)
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE workspace_id=$1`, workspace).Scan(&count); err != nil || count != 1 {
		t.Fatalf("a replay or declined history generated new messages: %d (%v)", count, err)
	}
	deliver("201", "account_update", `{"event":"PARTNER_REMOVED","waba_info":{"waba_id":"201"}}`)
	var status string
	if err := pool.QueryRow(ctx, `SELECT status FROM connections WHERE workspace_id=$1`, workspace).Scan(&status); err != nil || status != "disconnected" {
		t.Fatalf("account removal did not disconnect the integration: %q (%v)", status, err)
	}
}
