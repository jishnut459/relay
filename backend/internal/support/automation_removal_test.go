package support

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func TestWorkflowRoutesRemoved(t *testing.T) {
	mux := http.NewServeMux()
	(&Server{}).Register(mux)
	for _, route := range []struct{ method, path string }{
		{"GET", "/workflow"},
		{"PUT", "/workflow"},
		{"POST", "/workflow/publish"},
		{"POST", "/workflow/simulate"},
	} {
		t.Run(route.method+route.path, func(t *testing.T) {
			response := httptest.NewRecorder()
			mux.ServeHTTP(response, httptest.NewRequest(route.method, "/api/v1/workspaces/00000000-0000-0000-0000-000000000001"+route.path, nil))
			if response.Code != http.StatusNotFound {
				t.Fatalf("removed route returned %d", response.Code)
			}
		})
	}
}

func TestAutomationRemovalMigration(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	apply := func(direction string) {
		t.Helper()
		data, err := os.ReadFile("../../db/migrations/000011_remove_automations." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, string(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("down")
	// Exercise existing data in two tenants, including published/pinned flows.
	for _, name := range []string{"First business", "Other business"} {
		var workspace, contact, conversation, version string
		if err := pool.QueryRow(ctx, `INSERT INTO workspaces(name) VALUES($1) RETURNING id`, name).Scan(&workspace); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'919876543210','Customer') RETURNING id`, workspace).Scan(&contact); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO conversations(workspace_id,contact_id,human) VALUES($1,$2,true) RETURNING id`, workspace, contact).Scan(&conversation); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO workflow_versions(workspace_id,graph) VALUES($1,'{}') RETURNING id`, workspace).Scan(&version); err != nil {
			t.Fatal(err)
		}
		for _, fixture := range []struct {
			query string
			args  []any
		}{
			{`INSERT INTO workflow_drafts(workspace_id,graph) VALUES($1,'{}')`, []any{workspace}},
			{`UPDATE workspaces SET workflow_id=$2 WHERE id=$1`, []any{workspace, version}},
			{`INSERT INTO workflow_runs(workspace_id,conversation_id,version_id,node_id) VALUES($1,$2,$3,'start')`, []any{workspace, conversation, version}},
			{`INSERT INTO messages(workspace_id,conversation_id,direction,body,state,client_key) VALUES
			 ($1,$2,'outbound','queued bot','queued',NULL),
			 ($1,$2,'outbound','retrying bot','retrying',NULL),
			 ($1,$2,'outbound','sent bot','read',NULL),
			 ($1,$2,'outbound','agent reply','queued','agent-reply-key'),
			 ($1,$2,'inbound','customer','received',NULL)`, []any{workspace, conversation}},
		} {
			if _, err := pool.Exec(ctx, fixture.query, fixture.args...); err != nil {
				t.Fatal(err)
			}
		}
	}
	apply("up")
	var valid bool
	err := pool.QueryRow(ctx, `SELECT
	 to_regclass('workflow_drafts') IS NULL AND to_regclass('workflow_versions') IS NULL AND to_regclass('workflow_runs') IS NULL
	 AND NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND ((table_name='workspaces' AND column_name='workflow_id') OR (table_name='conversations' AND column_name='human')))
	 AND (SELECT count(*)=4 FROM messages WHERE state='failed' AND failure='Automations were removed')
	 AND (SELECT count(*)=2 FROM messages WHERE body='agent reply' AND state='queued')
	 AND (SELECT count(*)=2 FROM messages WHERE body='sent bot' AND state='read')
	 AND (SELECT count(*)=2 FROM messages WHERE direction='inbound' AND state='received')
	 AND (SELECT count(*)=2 FROM conversations)`).Scan(&valid)
	if err != nil || !valid {
		t.Fatalf("migration did not preserve inbox data and stop pending bots: valid=%v err=%v", valid, err)
	}
	apply("down")
	if err = pool.QueryRow(ctx, `SELECT (SELECT count(*)=0 FROM workflow_drafts) AND (SELECT count(*)=0 FROM workflow_versions) AND (SELECT count(*)=0 FROM workflow_runs) AND (SELECT count(*)=10 FROM messages)`).Scan(&valid); err != nil || !valid {
		t.Fatalf("schema rollback lost inbox data: valid=%v err=%v", valid, err)
	}
	apply("up")
}
