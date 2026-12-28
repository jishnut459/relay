package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestTemplateChoicesReportPurposeAndUse(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0", Local: true}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("choices-owner@example.test")
	wid, otherID := owner.workspace("Choices"), owner.workspace("Other")
	base, other := "/api/v1/workspaces/"+wid, "/api/v1/workspaces/"+otherID
	choices := func(workspace string) map[string]templateChoice {
		t.Helper()
		var out []templateChoice
		if err := json.Unmarshal(owner.request("GET", workspace+"/templates", nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		found := map[string]templateChoice{}
		for _, choice := range out {
			found[choice.Name+" "+choice.Language] = choice
		}
		return found
	}
	send := func(workspace, client, template, language, mode, state string) {
		t.Helper()
		if _, err := pool.Exec(ctx, `WITH c AS (INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'91'||$2,'Customer')
				ON CONFLICT(workspace_id,phone) DO UPDATE SET name=excluded.name RETURNING id),
			v AS (INSERT INTO conversations(workspace_id,contact_id) SELECT $1,id FROM c RETURNING id)
			INSERT INTO messages(workspace_id,conversation_id,direction,body,client_key,state,template_name,template_language,connection_mode)
			SELECT $1,id,'outbound','x',$2,$5,$3,$4,$6 FROM v`, workspace, client, template, language, state, mode); err != nil {
			t.Fatal(err)
		}
	}
	for _, workspace := range []string{base, other} {
		owner.request("PUT", workspace+"/connection", map[string]string{"mode": "fake"}, 204)
	}
	var draft templateDraftRecord
	body := owner.request("POST", base+"/template-drafts", map[string]any{"name": "order_shipped", "language": "en_US",
		"body": "Hi {{customer_name}}, it is on its way.", "examples": map[string]string{"customer_name": "Sam"}, "purpose": "orders"}, 201)
	if err := json.Unmarshal(body, &draft); err != nil {
		t.Fatal(err)
	}
	owner.request("POST", base+"/template-drafts/"+draft.ID+"/submit", map[string]int{"revision": draft.Revision}, 204)

	send(wid, "client-01", "order_update", "en_GB", "fake", "read")
	send(wid, "client-02", "order_update", "en_GB", "fake", "queued")
	send(wid, "client-03", "order_update", "en_US", "fake", "failed")
	send(wid, "client-04", "order_update", "en_US", "live", "read")
	send(otherID, "client-05", "order_shipped", "en_US", "fake", "read")

	got := choices(base)
	if got["order_shipped en_US"].Purpose != "orders" || got["order_shipped en_US"].Uses != 0 {
		t.Fatal("purpose missing, or another workspace's send counted", got["order_shipped en_US"])
	}
	if got["order_update en_GB"].Uses != 2 || got["order_update en_US"].Uses != 0 {
		t.Fatal("uses should count this language's sends that did not fail, in this mode", got)
	}
	for name, choice := range choices(other) {
		if choice.Uses != 0 || choice.Purpose != "" {
			t.Fatal("another workspace's template details", name, choice)
		}
	}
}
