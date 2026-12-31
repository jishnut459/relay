package support

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

func TestMapPosition(t *testing.T) {
	for value, want := range map[string]bool{
		"9.9312, 76.2673": true, "-90,180": true, "0, 0": true,
		"": false, "9.9": false, "91, 0": false, "0, 181": false, "1, 2, 3": false, "Kochi": false, "NaN, 0": false, "1e1, 0": false, "0x1, 0": false,
	} {
		if _, _, ok := mapPosition(value); ok != want {
			t.Errorf("%q: got %v", value, ok)
		}
	}
	if latitude, longitude, _ := mapPosition(" 9.9312 ,76.2673 "); latitude != "9.9312" || longitude != "76.2673" {
		t.Error(latitude, longitude)
	}
}

func TestLocationHeaderDraft(t *testing.T) {
	d := baseDraft()
	d.HeaderFormat, d.HeaderMedia = "location", "00000000-0000-0000-0000-000000000001"
	d.Place = map[string]string{placeName: "Relay Bakes"}
	if !d.normalize() || d.HeaderMedia != "" || d.HeaderFormat != locationHeader {
		t.Fatal("not accepted", d)
	}
	if detail := d.validate(); detail != "" {
		t.Fatal(detail)
	}
	encoded, _ := json.Marshal(d.components())
	if !strings.Contains(string(encoded), `{"type":"HEADER","format":"LOCATION"}`) || strings.Contains(string(encoded), "Relay Bakes") {
		t.Fatal(string(encoded))
	}
	account := templateAccount{Mode: "live", WABA: "456", Phone: "123"}
	m := metaTemplate{ID: "9", Name: d.Name, Language: d.Language, Format: d.Format, Category: d.Category, Components: d.components()}
	if !d.matches(m, account) {
		t.Fatal("its own template does not match")
	}
	d.Place[placePosition] = "Kochi"
	if d.validate() == "" {
		t.Fatal("accepted a wrong position")
	}
	d.Place = map[string]string{"button.0": "x"}
	if d.normalize() {
		t.Fatal("accepted an unknown place field")
	}
	d.Place, d.Header = nil, "Text too"
	if d.validate() == "" {
		t.Fatal("accepted two headers")
	}
	d.HeaderFormat, d.Place = "", map[string]string{placeName: "Left over"}
	if !d.normalize() || d.Place != nil {
		t.Fatal("kept a place without a location header")
	}
}

func TestMoreThanTwentyVariables(t *testing.T) {
	d := templateDraft{Name: "many", Language: "en_US", Format: positional, Body: "Values", Examples: map[string]string{}}
	values := make([]string, 101)
	for i := range values {
		field := strconv.Itoa(i + 1)
		d.Body += " {{" + field + "}}"
		d.Examples[field], values[i] = "x", "v"
	}
	d.Body += " end."
	if !d.normalize() {
		t.Fatal("not accepted")
	}
	if detail := d.validate(); detail != "" {
		t.Fatal(detail)
	}
	if _, err := (Template{Body: d.Body, Format: positional}).render(values, nil); err != nil {
		t.Fatal(err)
	}
}

func TestLocationHeaderSend(t *testing.T) {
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
	owner.login("location-owner@example.test")
	wid := owner.workspace("Location")
	other := &testClient{t: t, url: server.URL}
	other.login("location-other@example.test")
	foreign := other.workspace("Location other")
	secret, _ := s.seal([]byte("token"))
	for i, id := range []string{wid, foreign} {
		if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status) VALUES($1,'live',$2,$2,$3,'connected')`, id, strconv.Itoa(123+i), secret); err != nil {
			t.Fatal(err)
		}
	}
	var contact, conversation string
	if err := pool.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,'919876543210','Customer') RETURNING id`, wid).Scan(&contact); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO conversations(workspace_id,contact_id,last_inbound) VALUES($1,$2,now()-interval '25 hours') RETURNING id`, wid, contact).Scan(&conversation); err != nil {
		t.Fatal(err)
	}
	created, posted, sent := false, "", ""
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		response := `{"data":[]}`
		if r.Method == "GET" && created {
			response = `{"data":[{"id":"9","name":"pickup","language":"en_US","status":"APPROVED","category":"UTILITY",
				"components":[{"type":"HEADER","format":"LOCATION"},{"type":"BODY","text":"Hi {{1}}, it is ready.","example":{"body_text":[["Priya"]]}}]}]}`
		}
		if r.Method == "POST" {
			b, _ := io.ReadAll(r.Body)
			if strings.HasSuffix(r.URL.Path, "/message_templates") {
				posted, created, response = string(b), true, `{"id":"9","status":"APPROVED","category":"UTILITY"}`
			} else {
				sent, response = string(b), `{"messages":[{"id":"wamid.location"}]}`
			}
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(response))}, nil
	})}

	place := map[string]string{placeName: "Relay Bakes", placeAddress: "MG Road, Kochi", placePosition: "9.9312, 76.2673"}
	drafts := "/api/v1/workspaces/" + wid + "/template-drafts"
	var saved struct {
		ID       string
		Revision int
	}
	_ = json.Unmarshal(owner.request("POST", drafts, map[string]any{"name": "pickup", "language": "en_US", "parameter_format": "POSITIONAL",
		"header_format": "LOCATION", "body": "Hi {{1}}, it is ready.", "examples": map[string]string{"1": "Priya"}, "usual_place": place}, 201), &saved)
	// No sample file and no Meta app ID are needed.
	owner.request("POST", drafts+"/"+saved.ID+"/submit", map[string]any{"revision": saved.Revision}, 204)
	if !strings.Contains(posted, `"format":"LOCATION"`) || strings.Contains(posted, "Relay Bakes") {
		t.Fatal(posted)
	}

	list := func(client *testClient, workspace string) Template {
		t.Helper()
		var listed []Template
		_ = json.Unmarshal(client.request("GET", "/api/v1/workspaces/"+workspace+"/templates", nil, 200), &listed)
		if len(listed) != 1 || listed[0].HeaderFormat != locationHeader {
			t.Fatal(listed)
		}
		return listed[0]
	}
	template := list(owner, wid)
	if template.Place[placeName] != "Relay Bakes" || template.Hints["1"] != "Priya" {
		t.Fatal(template)
	}
	// Another workspace with the same template never sees the place.
	if leaked := list(other, foreign); leaked.Place != nil {
		t.Fatal(leaked)
	}

	messages := "/api/v1/workspaces/" + wid + "/conversations/" + conversation + "/messages"
	send := func(key string, extra map[string]string, status int) string {
		t.Helper()
		var out struct{ ID string }
		_ = json.Unmarshal(owner.request("POST", messages, map[string]any{"template": "pickup", "language": "en_US", "template_version": template.Version,
			"template_values": []string{"Mira"}, "template_extra_values": extra, "client_key": key}, status), &out)
		return out.ID
	}
	send("location-none", nil, 400)
	send("location-wrong", map[string]string{placeName: "A", placeAddress: "B", placePosition: "Kochi"}, 400)
	id := send("location-right", place, 201)
	if err := (&sendWorker{s: s}).Work(ctx, &river.Job[SendArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: SendArgs{Workspace: wid, Message: id}}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(sent, `"type":"location"`) || !strings.Contains(sent, `"latitude":"9.9312"`) || !strings.Contains(sent, `"longitude":"76.2673"`) || !strings.Contains(sent, `"name":"Relay Bakes"`) || !strings.Contains(sent, `"address":"MG Road, Kochi"`) {
		t.Fatal(sent)
	}
	var state, body string
	if err := pool.QueryRow(ctx, `SELECT state,body FROM messages WHERE id=$1`, id).Scan(&state, &body); err != nil || state != "sent" || body != "Relay Bakes\nMG Road, Kochi\n\nHi Mira, it is ready." {
		t.Fatal(err, state, body)
	}
	// The inbox draws the parts. A plain message has none, and neither has
	// another workspace's view.
	owner.request("POST", messages, map[string]any{"body": "Call back", "note": true, "client_key": "location-note"}, 201)
	var shown []struct {
		ID     string
		Layout *sentTemplate `json:"template_layout"`
	}
	_ = json.Unmarshal(owner.request("GET", messages, nil, 200), &shown)
	if len(shown) != 2 || shown[0].Layout != nil || shown[1].ID != id || shown[1].Layout == nil ||
		*shown[1].Layout.Place != (sentPlace{Name: "Relay Bakes", Address: "MG Road, Kochi"}) || shown[1].Layout.Body != "Hi Mira, it is ready." {
		t.Fatal(shown)
	}
	other.request("GET", messages, nil, 403)
}
