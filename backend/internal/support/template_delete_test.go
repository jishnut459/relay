package support

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestTemplateDelete(t *testing.T) {
	ctx := context.Background()
	pool := database(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0"}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("delete-owner@example.test")
	agent := &testClient{t: t, url: server.URL}
	agent.login("delete-agent@example.test")
	wid := owner.workspace("Delete")
	other := owner.workspace("Other")
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,email,user_id,role)
		SELECT $1,email,id,'agent' FROM users WHERE email='delete-agent@example.test'`, wid); err != nil {
		t.Fatal(err)
	}
	base := "/api/v1/workspaces/" + wid
	library := base + "/template-library"
	getLibrary := func() map[string]templateLibraryEntry {
		t.Helper()
		var out templateLibrary
		if err := json.Unmarshal(owner.request("GET", library, nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		entries := map[string]templateLibraryEntry{}
		for _, e := range out.Entries {
			entries[e.Name+" "+e.Language] = e
		}
		return entries
	}
	newDraft := func(name string) string {
		t.Helper()
		var draft templateDraftRecord
		input := map[string]any{"name": name, "language": "en_US", "body": "Your order is ready."}
		if err := json.Unmarshal(owner.request("POST", base+"/template-drafts", input, 201), &draft); err != nil {
			t.Fatal(err)
		}
		return draft.ID
	}

	secret, _ := s.seal([]byte("test-delete-token"))
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status)
		VALUES($1,'live','123','456',$2,'connected')`, wid, secret); err != nil {
		t.Fatal(err)
	}
	// The fake Meta account: template ID to definition.
	body := []templateComponent{{Type: "BODY", Text: "Your order is ready."}}
	provider := map[string]metaTemplate{
		"11": {ID: "11", Name: "offer", Language: "en_US", Category: "UTILITY", Status: "APPROVED", Components: body},
		"12": {ID: "12", Name: "offer", Language: "en_GB", Category: "UTILITY", Status: "APPROVED", Components: body},
		"13": {ID: "13", Name: "stopped", Language: "en_US", Category: "UTILITY", Status: "DISABLED", Components: body},
	}
	deleteStatus, deleted := 200, []string{}
	var onDelete func()
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		status, response := 200, []byte(`{"success":true}`)
		switch r.Method {
		case "GET":
			rows := []metaTemplate{}
			for _, m := range provider {
				rows = append(rows, m)
			}
			response, _ = json.Marshal(map[string]any{"data": rows})
		case "POST":
			var m metaTemplate
			_ = json.NewDecoder(r.Body).Decode(&m)
			m.ID, m.Status = "99", "APPROVED"
			provider[m.ID] = m
			response, _ = json.Marshal(m)
		case "DELETE":
			id, name := r.URL.Query().Get("hsm_id"), r.URL.Query().Get("name")
			if r.URL.Path != "/v24.0/456/message_templates" || r.Header.Get("Authorization") != "Bearer test-delete-token" ||
				id == "" || name != provider[id].Name {
				t.Errorf("unexpected delete: %s", r.URL)
			}
			deleted = append(deleted, id)
			if onDelete != nil {
				onDelete()
			}
			if deleteStatus == 0 {
				return nil, io.ErrUnexpectedEOF
			}
			status = deleteStatus
			if status == 200 {
				delete(provider, id)
			} else {
				response = []byte(`{"error":{"code":100}}`)
			}
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(string(response)))}, nil
	})}

	// A never-submitted draft goes without asking Meta.
	draft := newDraft("unsent")
	if !getLibrary()["unsent en_US"].Deletable {
		t.Fatal("draft is not deletable")
	}
	agent.request("DELETE", library+"/"+draft, nil, 403)
	owner.request("DELETE", "/api/v1/workspaces/"+other+"/template-library/"+draft, nil, 404)
	owner.request("DELETE", library+"/"+draft, nil, 204)
	if _, ok := getLibrary()["unsent en_US"]; ok || len(deleted) != 0 {
		t.Fatal("draft remains or Meta was called", deleted)
	}

	// Only the chosen language is deleted, and a failure keeps it listed.
	if !getLibrary()["offer en_US"].Deletable || getLibrary()["stopped en_US"].Deletable {
		t.Fatal(getLibrary())
	}
	owner.request("DELETE", library+"/13", nil, 409)
	deleteStatus = 400
	owner.request("DELETE", library+"/11", nil, 422)
	deleteStatus = 0
	owner.request("DELETE", library+"/11", nil, 503)
	if _, ok := getLibrary()["offer en_US"]; !ok {
		t.Fatal("failed delete removed the template")
	}
	deleteStatus, deleted = 200, nil
	owner.request("DELETE", library+"/11", nil, 204)
	owner.request("DELETE", library+"/11", nil, 204) // already gone
	entries := getLibrary()
	if _, ok := entries["offer en_US"]; ok || len(deleted) != 1 || entries["offer en_GB"].ID != "12" {
		t.Fatal(deleted, entries)
	}

	// A submitted draft is removed at Meta and here.
	sent := newDraft("sent")
	owner.request("POST", base+"/template-drafts/"+sent+"/submit", map[string]int{"revision": 1}, 204)
	// Another account cannot be asked to delete it.
	if _, err := pool.Exec(ctx, `UPDATE connections SET waba_id='567' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	deleted = nil
	owner.request("DELETE", library+"/"+sent, nil, 409)
	if _, err := pool.Exec(ctx, `UPDATE connections SET waba_id='456' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	deleteStatus = 0
	owner.request("DELETE", library+"/"+sent, nil, 503)
	if getLibrary()["sent en_US"].DraftID != sent {
		t.Fatal("failed delete removed the draft")
	}
	deleteStatus, deleted = 200, nil
	owner.request("DELETE", library+"/"+sent, nil, 204)
	if _, ok := getLibrary()["sent en_US"]; ok || len(deleted) != 1 || deleted[0] != "99" {
		t.Fatal(deleted, getLibrary())
	}

	// Deleted in WhatsApp Manager: only the local record remains to remove.
	gone := newDraft("gone")
	owner.request("POST", base+"/template-drafts/"+gone+"/submit", map[string]int{"revision": 1}, 204)
	delete(provider, "99")
	deleted = nil
	// Meta may not list a new submission yet.
	owner.request("DELETE", library+"/"+gone, nil, 409)
	if _, err := pool.Exec(ctx, `UPDATE whatsapp_template_attempts SET started_at=now()-interval '3 minutes' WHERE draft_id=$1`, gone); err != nil {
		t.Fatal(err)
	}
	if !getLibrary()["gone en_US"].Deletable {
		t.Fatal("unlisted template is not deletable")
	}
	owner.request("DELETE", library+"/"+gone, nil, 204)
	if _, ok := getLibrary()["gone en_US"]; ok || len(deleted) != 0 {
		t.Fatal(deleted, getLibrary())
	}

	// An unconfirmed submission is not dropped before Meta has had time to list it.
	pending := newDraft("pending")
	owner.request("POST", base+"/template-drafts/"+pending+"/submit", map[string]int{"revision": 1}, 204)
	delete(provider, "99")
	if _, err := pool.Exec(ctx, `UPDATE whatsapp_template_attempts SET state='uncertain',provider_id='' WHERE draft_id=$1`, pending); err != nil {
		t.Fatal(err)
	}
	owner.request("DELETE", library+"/"+pending, nil, 409)
	if _, err := pool.Exec(ctx, `UPDATE whatsapp_template_attempts SET started_at=now()-interval '3 minutes' WHERE draft_id=$1`, pending); err != nil {
		t.Fatal(err)
	}
	owner.request("DELETE", library+"/"+pending, nil, 204)

	// Meta deleted it but the answer was lost: the entry can still be removed.
	lost := newDraft("lost")
	owner.request("POST", base+"/template-drafts/"+lost+"/submit", map[string]int{"revision": 1}, 204)
	m := provider["99"]
	m.Status = "PENDING_DELETION"
	provider["99"] = m
	deleted = nil
	if !getLibrary()["lost en_US"].Deletable {
		t.Fatal("pending deletion leaves the draft stuck", getLibrary()["lost en_US"])
	}
	owner.request("DELETE", library+"/"+lost, nil, 204)
	delete(provider, "99")
	if _, ok := getLibrary()["lost en_US"]; ok || len(deleted) != 0 {
		t.Fatal(deleted, getLibrary())
	}

	// Closing the page during a delete must not leave half of it done.
	closed := newDraft("closed")
	owner.request("POST", base+"/template-drafts/"+closed+"/submit", map[string]int{"revision": 1}, 204)
	leaving, leave := context.WithCancel(ctx)
	onDelete = func() { leave(); time.Sleep(200 * time.Millisecond) }
	req, _ := http.NewRequestWithContext(leaving, "DELETE", server.URL+library+"/"+closed, nil)
	req.Header.Set("Origin", "http://localhost:3000")
	req.Header.Set("X-CSRF", "1")
	req.AddCookie(owner.cookie)
	if res, err := http.DefaultClient.Do(req); err == nil {
		res.Body.Close()
		t.Fatal("request was not abandoned", res.Status)
	}
	onDelete = nil
	eventually(t, func() bool {
		var left int
		_ = pool.QueryRow(ctx, `SELECT count(*) FROM whatsapp_template_drafts WHERE id=$1`, closed).Scan(&left)
		return left == 0
	})

	// Built-in practice templates stay.
	s.Local = true
	if _, err := pool.Exec(ctx, `UPDATE connections SET mode='fake' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	if getLibrary()["hello_world en_US"].Deletable {
		t.Fatal("built-in template is deletable")
	}
	owner.request("DELETE", library+"/simulated-hello-world", nil, 409)
}
