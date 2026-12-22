package support

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestTemplateLibrarySubmissionRecoveryAndIsolation(t *testing.T) {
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
	owner.login("library-owner@example.test")
	agent := &testClient{t: t, url: server.URL}
	agent.login("library-agent@example.test")
	wid := owner.workspace("Templates")
	other := owner.workspace("Other")
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,email,user_id,role)
		SELECT $1,email,id,'agent' FROM users WHERE email='library-agent@example.test'`, wid); err != nil {
		t.Fatal(err)
	}
	base := "/api/v1/workspaces/" + wid
	drafts, library := base+"/template-drafts", base+"/template-library"
	getLibrary := func() templateLibrary {
		t.Helper()
		var out templateLibrary
		if err := json.Unmarshal(owner.request("GET", library, nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	if out := getLibrary(); out.Connected || out.CatalogError == "" || len(out.Entries) != 0 {
		t.Fatal(out)
	}
	var draft templateDraftRecord
	newInput := map[string]any{"name": "order_status", "language": "en_US"}
	if err := json.Unmarshal(owner.request("POST", drafts, newInput, 201), &draft); err != nil {
		t.Fatal(err)
	}
	edit := drafts + "/" + draft.ID
	submit := edit + "/submit"
	agent.request("GET", library, nil, 403)
	agent.request("POST", drafts, newInput, 403)
	agent.request("PUT", edit, newInput, 403)
	agent.request("POST", submit, map[string]int{"revision": draft.Revision}, 403)
	owner.request("PUT", "/api/v1/workspaces/"+other+"/template-drafts/"+draft.ID, newInput, 404)
	owner.request("POST", submit, map[string]int{"revision": draft.Revision}, 400)
	if out := getLibrary(); len(out.Entries) != 1 || !out.Entries[0].Editable || out.Entries[0].Body != "" {
		t.Fatal(out)
	}
	d := templateDraft{Name: "order_status", Language: "en_US", Format: named, Body: "Hello {{customer_name}}, your order is ready.", Footer: "Pickup desk", Examples: map[string]string{"customer_name": "Sam"}}
	updated := struct {
		templateDraft
		Revision int `json:"revision"`
	}{d, draft.Revision}
	if err := json.Unmarshal(owner.request("PUT", edit, updated, 200), &draft); err != nil {
		t.Fatal(err)
	}
	owner.request("PUT", edit, updated, 409)

	secret, _ := s.seal([]byte("test-management-token"))
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status)
		VALUES($1,'live','123','456',$2,'connected')`, wid, secret); err != nil {
		t.Fatal(err)
	}
	var phase atomic.Int32
	var posts atomic.Int32
	postStarted, releasePost := make(chan struct{}), make(chan struct{})
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "graph.facebook.com" || r.URL.Path != "/v24.0/456/message_templates" ||
			r.Header.Get("Authorization") != "Bearer test-management-token" {
			t.Errorf("unexpected provider request: %s %s", r.Method, r.URL)
		}
		status, response := 200, []byte(nil)
		switch {
		case r.Method == "POST":
			posts.Add(1)
			data, _ := io.ReadAll(r.Body)
			var sent struct {
				Name, Language, Category string
				Format                   string `json:"parameter_format"`
				Components               []templateComponent
			}
			_ = json.Unmarshal(data, &sent)
			if sent.Name != d.Name || sent.Language != d.Language || sent.Category != "UTILITY" ||
				sent.Format != named || len(sent.Components) != 2 || sent.Components[0].Example.Named[0].Value != "Sam" {
				t.Errorf("unexpected create definition %s", data)
			}
			close(postStarted)
			<-releasePost
			return nil, io.ErrUnexpectedEOF
		case phase.Load() == 0:
			status, response = 400, []byte(`{"error":{"code":10}}`)
		case r.URL.Query().Get("after") == "":
			rows := make([]metaTemplate, 100)
			for i := range rows {
				rows[i] = metaTemplate{ID: "external", Name: "example", Language: "en_US", Status: "APPROVED",
					Components: []templateComponent{{Type: "HEADER", Text: "Unsupported"}}}
			}
			response, _ = json.Marshal(map[string]any{"data": rows, "paging": map[string]any{
				"next": "https://example.invalid/ignore?access_token=never-forward", "cursors": map[string]string{"after": "cursor+2"},
			}})
		default:
			if r.URL.Query().Get("after") != "cursor+2" {
				t.Errorf("bad cursor: %v", r.URL)
			}
			rows := []metaTemplate{{ID: "external-last", Name: "external_last", Language: "en_GB", Status: "APPROVED",
				Components: []templateComponent{{Type: "BODY", Text: "Found on page two"}}}}
			if phase.Load() >= 2 {
				m := metaTemplate{ID: "provider-result", Name: d.Name, Language: d.Language, Format: named,
					Status: "PENDING", Category: "MARKETING", Components: d.components()}
				if phase.Load() == 2 {
					m.Components[0].Text = "Different {{customer_name}} definition."
				} else if phase.Load() == 4 {
					m.Status, m.Rejection = "REJECTED", "INCORRECT_CATEGORY"
				}
				rows = append(rows, m)
			}
			response, _ = json.Marshal(map[string]any{"data": rows})
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(string(response)))}, nil
	})}
	request := map[string]any{"revision": draft.Revision}
	owner.request("POST", submit, request, 503)
	if out := getLibrary(); !strings.Contains(out.CatalogError, "permission") || len(out.Entries) != 1 || !out.Entries[0].Editable {
		t.Fatal(out)
	}
	phase.Store(1)
	if out := getLibrary(); len(out.Entries) != 102 || out.Entries[1].Unsupported == "" || out.Entries[101].Name != "external_last" {
		t.Fatalf("paginated catalog did not retain the local draft and unsupported definitions: %d", len(out.Entries))
	}
	done := make(chan struct{})
	concurrent := *owner
	go func() {
		defer close(done)
		concurrent.request("POST", submit, request, 503)
	}()
	select {
	case <-postStarted:
	case <-done:
		t.Fatal("submission stopped before it reached Meta")
	}
	owner.request("POST", submit, request, 409)
	close(releasePost)
	<-done
	if posts.Load() != 1 {
		t.Fatal("duplicate POST attempted")
	}
	if out := getLibrary(); out.Entries[0].Status != "SUBMISSION_UNCONFIRMED" || out.Entries[0].Editable || out.Entries[0].CanRetry {
		t.Fatal(out.Entries[0])
	}
	if _, err := pool.Exec(ctx, `UPDATE whatsapp_template_attempts SET started_at=now()-interval '3 minutes' WHERE draft_id=$1`, draft.ID); err != nil {
		t.Fatal(err)
	}
	if out := getLibrary(); !out.Entries[0].CanRetry {
		t.Fatal(out.Entries[0])
	}
	phase.Store(2)
	owner.request("POST", submit, map[string]any{"revision": draft.Revision, "retry": true}, 409)
	phase.Store(3)
	if out := getLibrary(); len(out.Entries) != 102 || out.Entries[0].Category != "MARKETING" || out.Entries[0].Status != "PENDING" {
		t.Fatal(out.Entries[0])
	}
	owner.request("POST", submit, request, 204)
	if posts.Load() != 1 {
		t.Fatal("reconciled submission was posted again")
	}
	phase.Store(4)
	if out := getLibrary(); out.Entries[0].Status != "REJECTED" || out.Entries[0].Rejection != "INCORRECT_CATEGORY" ||
		out.Entries[0].Examples["customer_name"] != "Sam" {
		t.Fatal(out.Entries[0])
	}
	if _, err := pool.Exec(ctx, `UPDATE connections SET waba_id='567' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE connections SET status='disconnected' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	if out := getLibrary(); !strings.Contains(out.Entries[0].Notice, "original") || out.Entries[0].Status != "REJECTED" {
		t.Fatal(out.Entries[0])
	}
	// Rows stored before normalisation must not surface Meta's placeholder.
	if _, err := pool.Exec(ctx, `UPDATE whatsapp_template_attempts SET rejection='NONE' WHERE draft_id=$1`, draft.ID); err != nil {
		t.Fatal(err)
	}
	if out := getLibrary(); out.Entries[0].Rejection != "" {
		t.Fatal(out.Entries[0])
	}
}
