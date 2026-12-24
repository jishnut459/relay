package support

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

func TestTemplateParameterValidation(t *testing.T) {
	for _, body := range []string{"{{0}}", "{{2}}", "{{1}} {{3}}", "{{customer_name}}", "{{21}}", "{{01}}", "{{oops", "oops}}"} {
		if _, valid := templateParameters(body); valid {
			t.Fatal("invalid placeholder accepted", body)
		}
	}
	params, valid := templateParameters("Hi {{1}}, order {{2}} for {{1}}")
	if !valid || len(params) != 2 {
		t.Fatal(params)
	}
	template := Template{Body: "Hi {{1}}, order {{2}} for {{1}}", Footer: "Thank you", Parameters: params}
	got, err := template.render([]string{"Aarav {{2}}", "ORD-1001"}, nil)
	if err != nil || got != "Hi Aarav {{2}}, order ORD-1001 for Aarav {{2}}\n\nThank you" {
		t.Fatal("recursive substitution or bad preview", got, err)
	}
	for _, values := range [][]string{nil, {"name"}, {"name", "id", "extra"}, {" ", "id"}, {"name\nnext", "id"}, {strings.Repeat("é", 513), "id"}} {
		if _, err := template.render(values, nil); err == nil {
			t.Fatal("invalid values accepted")
		}
	}
	large := Template{Body: strings.Repeat("x", 4090) + "{{1}}", Parameters: []string{"1"}}
	if _, err := large.render([]string{"too-long"}, nil); err == nil {
		t.Fatal("oversized render accepted")
	}
}

func TestParameterizedTemplatePersistenceAndProviderSend(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0"}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("template-owner@example.test")
	wid := owner.workspace("Templates")
	other := owner.workspace("Other")
	secret, _ := s.seal([]byte("template-provider-token"))
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status) VALUES($1,'live','123','456',$2,'connected')`, wid, secret); err != nil {
		t.Fatal(err)
	}
	var contact, conversation string
	if err := pool.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'919876543210','Customer') RETURNING id`, wid).Scan(&contact); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO conversations(workspace_id,contact_id,last_inbound) VALUES($1,$2,now()-interval '25 hours') RETURNING id`, wid, contact).Scan(&conversation); err != nil {
		t.Fatal(err)
	}
	base := "/api/v1/workspaces/" + wid + "/conversations/" + conversation + "/messages"
	status, body, sends := "APPROVED", "Hi {{1}}, order {{2}} is on its way.", 0
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Authorization") != "Bearer template-provider-token" {
			t.Fatal("missing provider authorization")
		}
		var response []byte
		if r.Method == "GET" {
			if (r.URL.Path != "/v24.0/456/message_templates" && r.URL.Path != "/v24.0/567/message_templates") || !strings.Contains(r.URL.Query().Get("fields"), "parameter_format") {
				t.Fatal(r.URL.Path)
			}
			response, _ = json.Marshal(map[string]any{"data": []any{
				map[string]any{"name": "order_update", "language": "en_US", "status": status, "parameter_format": "POSITIONAL", "components": []any{map[string]string{"type": "BODY", "text": body}, map[string]string{"type": "FOOTER", "text": "Thank you"}}},
				map[string]any{"name": "order_update", "language": "en_GB", "status": "APPROVED", "components": []any{map[string]string{"type": "BODY", "text": "Hello {{1}}, order {{2}}"}}},
				map[string]any{"name": "invalid", "language": "en_US", "status": "APPROVED", "components": []any{map[string]string{"type": "BODY", "text": "Gap {{2}}"}}},
				map[string]any{"name": "named", "language": "en_US", "status": "APPROVED", "parameter_format": "NAMED", "components": []any{map[string]string{"type": "BODY", "text": "Hi {{name}}"}}},
				map[string]any{"name": "header", "language": "en_US", "status": "APPROVED", "components": []any{map[string]string{"type": "BODY", "text": "Hi"}, map[string]string{"type": "HEADER", "text": "Title"}}},
			}})
		} else {
			sends++
			if r.URL.Path != "/v24.0/123/messages" {
				t.Fatal(r.URL.Path)
			}
			b, _ := io.ReadAll(r.Body)
			var sent struct {
				Type     string
				Template struct {
					Name       string
					Language   struct{ Code string }
					Components []struct {
						Type       string
						Parameters []struct {
							Type, Text string
							Name       string `json:"parameter_name"`
						}
					}
				}
			}
			if err := json.Unmarshal(b, &sent); err != nil {
				t.Fatal(err)
			}
			if sent.Type != "template" || sent.Template.Language.Code != "en_US" || len(sent.Template.Components) != 1 || sent.Template.Components[0].Type != "body" {
				t.Fatal(string(b))
			}
			p := sent.Template.Components[0].Parameters
			switch sent.Template.Name {
			case "order_update":
				if len(p) != 2 || p[0].Type != "text" || p[0].Text != "Aarav" || p[0].Name != "" || p[1].Text != "ORD-1001" {
					t.Fatal(string(b))
				}
				response = []byte(`{"messages":[{"id":"wamid.template.1"}]}`)
			case "named":
				if len(p) != 1 || p[0].Type != "text" || p[0].Name != "name" || p[0].Text != "Aarav" {
					t.Fatal(string(b))
				}
				response = []byte(`{"messages":[{"id":"wamid.template.named"}]}`)
			default:
				t.Fatal(string(b))
			}
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(string(response)))}, nil
	})}
	var templates []Template
	if err := json.Unmarshal(owner.request("GET", "/api/v1/workspaces/"+wid+"/templates", nil, 200), &templates); err != nil || len(templates) != 3 || len(templates[0].Parameters) != 2 || templates[2].Format != named {
		t.Fatal(err, templates)
	}
	owner.request("POST", base, map[string]any{"body": "outside window", "client_key": "text-too-late"}, 409)
	for i, values := range [][]string{nil, {"Aarav"}, {"Aarav", ""}, {"Aarav", "ORD-1001", "extra"}} {
		owner.request("POST", base, map[string]any{"template": "order_update", "language": "en_US", "template_values": values, "client_key": "invalid-params-" + string(rune('a'+i))}, 400)
	}
	queue := func(clientKey string) string {
		var out map[string]string
		input := map[string]any{"template": "order_update", "language": "en_US", "template_values": []string{"Aarav", "ORD-1001"}, "body": "Client body must be ignored", "client_key": clientKey}
		json.Unmarshal(owner.request("POST", base, input, 201), &out)
		owner.request("POST", base, input, 200)
		return out["id"]
	}
	message := queue("template-valid-001")
	// A job saved by the previous release has positional values and no version.
	if _, err := pool.Exec(ctx, `UPDATE messages SET template_version='' WHERE id=$1`, message); err != nil {
		t.Fatal(err)
	}
	var stored string
	var valuesJSON []byte
	if err := pool.QueryRow(ctx, `SELECT body,template_values FROM messages WHERE workspace_id=$1 AND id=$2`, wid, message).Scan(&stored, &valuesJSON); err != nil || stored != "Hi Aarav, order ORD-1001 is on its way.\n\nThank you" || !strings.Contains(string(valuesJSON), "ORD-1001") {
		t.Fatal(err, stored)
	}
	owner.request("POST", "/api/v1/workspaces/"+other+"/conversations/"+conversation+"/messages", map[string]any{"template": "order_update", "language": "en_US", "client_key": "tenant-cross-denied"}, 404)
	work := func(id string) {
		t.Helper()
		if err := (&sendWorker{s: s}).Work(ctx, &river.Job[SendArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: SendArgs{Workspace: wid, Message: id}}); err != nil {
			t.Fatal(err)
		}
	}
	work(message)
	if sends != 1 {
		t.Fatal("approved template not sent")
	}
	for _, scenario := range []string{"revoked", "changed"} {
		id := queue("template-later-" + scenario)
		if scenario == "revoked" {
			status = "PAUSED"
		} else {
			body = "Changed {{1}} {{2}}"
		}
		work(id)
		var state, failure string
		pool.QueryRow(ctx, `SELECT state,failure FROM messages WHERE id=$1`, id).Scan(&state, &failure)
		if state != "failed" || !strings.Contains(failure, "Template changed") || sends != 1 {
			t.Fatal("stale template sent", state, failure, sends)
		}
		status, body = "APPROVED", "Hi {{1}}, order {{2}} is on its way."
	}
	agent := &testClient{t: t, url: server.URL}
	agent.login("template-agent@example.test")
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role,assigned_only)
		SELECT $1,id,email,'agent',true FROM users WHERE email='template-agent@example.test'`, wid); err != nil {
		t.Fatal(err)
	}
	version := templates[2].Version
	namedInput := map[string]any{"template": "named", "language": "en_US", "template_version": version,
		"template_named_values": map[string]string{"name": "Aarav"}, "client_key": "template-named-001"}
	agent.request("POST", base, namedInput, 404)
	if _, err := pool.Exec(ctx, `UPDATE conversations SET assigned_to=(SELECT id FROM users WHERE email='template-agent@example.test')
		WHERE workspace_id=$1 AND id=$2`, wid, conversation); err != nil {
		t.Fatal(err)
	}
	namedInput["template_version"] = "stale"
	agent.request("POST", base, namedInput, 409)
	namedInput["template_version"] = version
	namedInput["template_named_values"] = map[string]string{"unexpected": "Aarav"}
	agent.request("POST", base, namedInput, 400)
	namedInput["template_named_values"] = map[string]string{"name": "Aarav"}
	var accepted struct{ ID string }
	_ = json.Unmarshal(agent.request("POST", base, namedInput, 201), &accepted)
	work(accepted.ID)
	if err := pool.QueryRow(ctx, `SELECT state,body FROM messages WHERE id=$1`, accepted.ID).Scan(&status, &stored); err != nil || sends != 2 || status != "sent" || stored != "Hi Aarav" {
		t.Fatal(err, sends, status, stored)
	}
	namedInput["client_key"] = "template-new-waba"
	_ = json.Unmarshal(agent.request("POST", base, namedInput, 201), &accepted)
	if _, err := pool.Exec(ctx, `UPDATE connections SET waba_id='567' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	work(accepted.ID)
	if err := pool.QueryRow(ctx, `SELECT state FROM messages WHERE id=$1`, accepted.ID).Scan(&status); err != nil || sends != 2 || status != "failed" {
		t.Fatal(err, sends, status)
	}
	// Downgrade makes unsent named messages recoverable and preserves positional
	// jobs and messages that still need delivery reconciliation.
	if _, err := pool.Exec(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,body,state,template_name,template_language,template_values)
		VALUES ($1,$2,'outbound','named rollback','queued','named','en_US','{"name":"Aarav"}'),
		       ($1,$2,'outbound','positional rollback','queued','order_update','en_US','["Aarav","ORD-1001"]'),
		       ($1,$2,'outbound','uncertain rollback','uncertain','named','en_US','{"name":"Aarav"}')`, wid, conversation); err != nil {
		t.Fatal(err)
	}
	rollback, err := os.ReadFile("../../db/migrations/000117_whatsapp_templates.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(rollback)); err != nil {
		t.Fatal(err)
	}
	for body, want := range map[string]string{"named rollback": "failed", "positional rollback": "queued", "uncertain rollback": "uncertain"} {
		if err := pool.QueryRow(ctx, `SELECT state FROM messages WHERE workspace_id=$1 AND body=$2`, wid, body).Scan(&status); err != nil || status != want {
			t.Fatal(body, err, status)
		}
	}
}
