package support

import (
	"bytes"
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

func (c *testClient) upload(workspace string, data []byte, status int) string {
	c.t.Helper()
	r, _ := http.NewRequest("POST", c.url+"/api/v1/workspaces/"+workspace+"/media", bytes.NewReader(data))
	r.Header.Set("Origin", "http://localhost:3000")
	r.Header.Set("X-CSRF", "1")
	r.AddCookie(c.cookie)
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	if res.StatusCode != status {
		c.t.Fatalf("upload: got %d want %d: %s", res.StatusCode, status, body)
	}
	var out struct{ ID string }
	_ = json.Unmarshal(body, &out)
	return out.ID
}

func sized(prefix string, size int) []byte {
	data := make([]byte, size)
	copy(data, prefix)
	return data
}

func TestTemplateMediaHeader(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0", MetaAppID: "app1"}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("media-owner@example.test")
	wid := owner.workspace("Media")
	other := &testClient{t: t, url: server.URL}
	other.login("media-other@example.test")
	otherID := other.workspace("Other")
	secret, _ := s.seal([]byte("token"))
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status) VALUES($1,'live','123','456',$2,'connected')`, wid, secret); err != nil {
		t.Fatal(err)
	}
	var contact, conversation string
	if err := pool.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'919876543210','Customer') RETURNING id`, wid).Scan(&contact); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO conversations(workspace_id,contact_id,last_inbound) VALUES($1,$2,now()) RETURNING id`, wid, contact).Scan(&conversation); err != nil {
		t.Fatal(err)
	}

	png := "\x89PNG\r\n\x1a\n"
	mp4 := "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
	image := owner.upload(wid, sized(png, 100), 201)
	video := owner.upload(wid, sized(mp4, 6<<20), 201)
	foreign := other.upload(otherID, sized(png, 100), 201)
	owner.upload(wid, sized(png, 6<<20), 400)
	owner.upload(wid, sized(mp4, 17<<20), 400)

	created, uploadFails, posted, sent, phoneUpload := false, true, "", "", ""
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		var b []byte
		if r.Body != nil {
			b, _ = io.ReadAll(r.Body)
		}
		status, response := 200, `{}`
		switch path := strings.TrimPrefix(r.URL.Path, "/v24.0/"); {
		case path == "456/message_templates" && r.Method == "GET":
			response = `{"data":[]}`
			if created {
				response = `{"data":[{"id":"9","name":"with_photo","language":"en_US","status":"APPROVED","category":"UTILITY","parameter_format":"NAMED",
					"components":[{"type":"HEADER","format":"IMAGE","example":{"header_handle":["x"]}},{"type":"BODY","text":"Your order."}]}]}`
			}
		case path == "app1/uploads":
			if uploadFails {
				status = 500
			} else if r.URL.Query().Get("file_type") != "image/png" || r.URL.Query().Get("file_length") != "100" {
				status = 400
			}
			response = `{"id":"upload:abc"}`
		case path == "upload:abc":
			if r.Header.Get("Authorization") != "OAuth token" || r.Header.Get("file_offset") != "0" || len(b) != 100 {
				status = 400
			}
			response = `{"h":"HANDLE"}`
		case path == "456/message_templates":
			posted, created = string(b), true
			response = `{"id":"9","status":"APPROVED","category":"UTILITY"}`
		case path == "123/media":
			phoneUpload, response = string(b), `{"id":"MEDIA9"}`
		case path == "123/messages":
			sent, response = string(b), `{"messages":[{"id":"wamid.media"}]}`
		default:
			status = 404
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(response))}, nil
	})}

	templates := "/api/v1/workspaces/" + wid + "/template-drafts"
	draft := map[string]any{"name": "with_photo", "language": "en_US", "body": "Your order.", "header_format": "IMAGE"}
	for _, refused := range []string{foreign, video} {
		draft["header_media_id"] = refused
		owner.request("POST", templates, draft, 400)
	}
	draft["header_media_id"] = image
	var saved struct {
		ID       string
		Revision int
	}
	_ = json.Unmarshal(owner.request("POST", templates, draft, 201), &saved)
	submit := templates + "/" + saved.ID + "/submit"
	owner.request("POST", submit, map[string]any{"revision": saved.Revision}, 503)
	var attempts int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM whatsapp_template_attempts WHERE workspace_id=$1`, wid).Scan(&attempts); err != nil || attempts != 0 || posted != "" {
		t.Fatal("submitted without a sample", err, attempts, posted)
	}
	uploadFails = false
	owner.request("POST", submit, map[string]any{"revision": saved.Revision}, 204)
	if !strings.Contains(posted, `"header_handle":["HANDLE"]`) || !strings.Contains(posted, `"format":"IMAGE"`) {
		t.Fatal(posted)
	}
	library := string(owner.request("GET", "/api/v1/workspaces/"+wid+"/template-library", nil, 200))
	if !strings.Contains(library, `"media_headers":true`) || !strings.Contains(library, `"sample_media_id":"`+image+`"`) || !strings.Contains(library, `"header_format":"IMAGE"`) {
		t.Fatal(library)
	}

	var listed []Template
	_ = json.Unmarshal(owner.request("GET", "/api/v1/workspaces/"+wid+"/templates", nil, 200), &listed)
	if len(listed) != 1 || listed[0].HeaderFormat != "IMAGE" || listed[0].SampleMedia != image {
		t.Fatal(listed)
	}
	// An agent who did not upload the sample can still see and send it.
	agent := &testClient{t: t, url: server.URL}
	agent.login("media-agent@example.test")
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role) SELECT $1,id,email,'agent' FROM users WHERE email='media-agent@example.test'`, wid); err != nil {
		t.Fatal(err)
	}
	agent.request("GET", "/api/v1/workspaces/"+wid+"/media/"+image, nil, 200)
	agent.request("GET", "/api/v1/workspaces/"+wid+"/media/"+video, nil, 404)

	messages := "/api/v1/workspaces/" + wid + "/conversations/" + conversation + "/messages"
	input := map[string]any{"template": "with_photo", "language": "en_US", "template_version": listed[0].Version, "client_key": "media-send-001"}
	owner.request("POST", messages, input, 400) // no file
	input["media_id"] = video
	owner.request("POST", messages, input, 400) // wrong type
	owner.request("POST", messages, map[string]any{"media_id": video, "client_key": "media-plain-video"}, 400)
	owner.request("POST", "/api/v1/workspaces/"+wid+"/quick-replies", map[string]any{"name": "clip", "body": "x", "media_id": video}, 400)
	input["media_id"] = image
	var queued struct{ ID string }
	_ = json.Unmarshal(owner.request("POST", messages, input, 201), &queued)
	if err := (&sendWorker{s: s}).Work(ctx, &river.Job[SendArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: SendArgs{Workspace: wid, Message: queued.ID}}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(phoneUpload, "filename=\"attachment.png\"\r\nContent-Type: image/png") || !strings.Contains(sent, `"type":"header"`) || !strings.Contains(sent, `"image":{"id":"MEDIA9"}`) || !strings.Contains(sent, `"type":"template"`) {
		t.Fatal(phoneUpload, sent)
	}
}

func TestTemplateMatchComparesHeaderFormat(t *testing.T) {
	d := baseDraft()
	d.HeaderFormat, d.HeaderMedia = "IMAGE", "00000000-0000-0000-0000-000000000001"
	d.normalize()
	account := templateAccount{Mode: "live", WABA: "456", Phone: "123"}
	m := metaTemplate{ID: "9", Name: d.Name, Language: d.Language, Format: d.Format, Category: d.Category, Components: d.components()}
	if !d.matches(m, account) {
		t.Fatal("its own template does not match")
	}
	m.Components[0].Format = "VIDEO"
	if d.matches(m, account) {
		t.Fatal("a video header matched an image draft")
	}
}
