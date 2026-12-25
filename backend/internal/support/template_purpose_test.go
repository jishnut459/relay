package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestTemplatePurpose(t *testing.T) {
	pool := database(t)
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
	owner.login("purpose-owner@example.test")
	base := "/api/v1/workspaces/" + owner.workspace("Purposes")
	other := "/api/v1/workspaces/" + owner.workspace("Other")
	purposes := func(workspace string) map[string]string {
		t.Helper()
		var out templateLibrary
		if err := json.Unmarshal(owner.request("GET", workspace+"/template-library", nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		found := map[string]string{}
		for _, entry := range out.Entries {
			found[entry.Name+" "+entry.Status] = entry.Purpose
		}
		return found
	}
	save := func(method, path, name, purpose string, revision, code int) templateDraftRecord {
		t.Helper()
		var draft templateDraftRecord
		body := owner.request(method, base+path, map[string]any{"name": name, "language": "en_US",
			"body": "Hi {{customer_name}}, your order is on its way.", "examples": map[string]string{"customer_name": "Sam"},
			"purpose": purpose, "revision": revision}, code)
		if code < 300 {
			if err := json.Unmarshal(body, &draft); err != nil {
				t.Fatal(err)
			}
		}
		return draft
	}

	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	shipped := save("POST", "/template-drafts", "order_shipped", " Orders ", 0, 201)
	reminder := save("POST", "/template-drafts", "reminder", "appointments", 0, 201)
	save("POST", "/template-drafts", "birthday", "birthdays", 0, 400)
	if got := purposes(base); got["order_shipped DRAFT"] != "orders" || got["reminder DRAFT"] != "appointments" {
		t.Fatal(got)
	}

	// Meta's copy replaces the draft in the library but knows no purpose.
	owner.request("POST", base+"/template-drafts/"+shipped.ID+"/submit", map[string]int{"revision": shipped.Revision}, 204)
	save("PUT", "/template-drafts/"+reminder.ID, "reminder", "", reminder.Revision, 200)
	got := purposes(base)
	if got["order_shipped APPROVED"] != "orders" || got["reminder DRAFT"] != "" {
		t.Fatal(got)
	}
	if builtin, ok := got["hello_world APPROVED"]; !ok || builtin != "" {
		t.Fatal(got)
	}
	for name, purpose := range purposes(other) {
		if purpose != "" {
			t.Fatalf("%s has another workspace's purpose %s", name, purpose)
		}
	}
}

func TestTemplatePurposeDoesNotAffectMeta(t *testing.T) {
	plain := baseDraft()
	plain.normalize()
	tagged := plain
	tagged.Purpose = "orders"
	if !tagged.normalize() || !reflect.DeepEqual(plain.components(), tagged.components()) {
		t.Fatal("purpose changed what Meta receives")
	}
	account := templateAccount{Mode: "fake"}
	meta, err := (&Server{Local: true}).createMetaTemplate(context.Background(), account, "1", tagged, "")
	if err != nil {
		t.Fatal(err)
	}
	meta.Name, meta.Language, meta.Format, meta.Components = plain.Name, plain.Language, plain.Format, plain.components()
	if !tagged.matches(meta, account) {
		t.Fatal("purpose stopped a submission from matching Meta's copy")
	}
}
