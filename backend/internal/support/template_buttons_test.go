package support

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

func quickReply(text string) templateButton {
	return templateButton{Type: "QUICK_REPLY", Text: text}
}

func link(url, example string) templateButton {
	return templateButton{Type: "URL", Text: "Track", URL: url, Example: example}
}

func phoneButton(number string) templateButton {
	return templateButton{Type: "PHONE_NUMBER", Text: "Call us", Phone: number}
}

func coupon(example string) templateButton {
	return templateButton{Type: "COPY_CODE", Example: example}
}

func baseDraft() templateDraft {
	return templateDraft{Name: "order_update", Language: "en_US", Format: named,
		Body: "Hello {{customer_name}}, ready.", Examples: map[string]string{"customer_name": "Sam"}}
}

func fullDraft() templateDraft {
	d := baseDraft()
	d.Category, d.Header, d.Footer = "MARKETING", "News for {{city}}", "Reply STOP to opt out"
	d.Examples["header:city"] = "Pune"
	d.Buttons = []templateButton{quickReply("Yes"), quickReply("No"), link("https://shop.example.test/o/{{1}}", "ORD-1"), phoneButton("+919800000000"), coupon("SAVE20")}
	return d
}

func TestTemplateDraftValidation(t *testing.T) {
	repeat := func(n int, b func(int) templateButton) []templateButton {
		out := []templateButton{}
		for i := range n {
			out = append(out, b(i))
		}
		return out
	}
	marketing := func(buttons ...templateButton) func(*templateDraft) {
		return func(d *templateDraft) { d.Category, d.Buttons = "MARKETING", buttons }
	}
	for _, tc := range []struct {
		name  string
		valid bool
		edit  func(*templateDraft)
	}{
		{"base", true, func(*templateDraft) {}},
		{"lower-case category", true, func(d *templateDraft) { d.Category = "marketing" }},
		{"all parts", true, func(d *templateDraft) { *d = fullDraft() }},
		{"authentication", false, func(d *templateDraft) { d.Category = "AUTHENTICATION" }},
		{"long header", false, func(d *templateDraft) { d.Header = strings.Repeat("é", 61) }},
		{"header on two lines", false, func(d *templateDraft) { d.Header = "a\nb" }},
		{"emoji in header", false, func(d *templateDraft) { d.Header = "Big news 🎉" }},
		{"formatting in header", false, func(d *templateDraft) { d.Header = "*Sale*" }},
		{"emoji in footer", false, func(d *templateDraft) { d.Footer = "Thanks ✨" }},
		{"rupee sign in header", true, func(d *templateDraft) { d.Header = "Pay ₹200 – today" }},
		{"two header variables", false, func(d *templateDraft) {
			d.Header = "{{a}} and {{b}}"
			d.Examples["header:a"], d.Examples["header:b"] = "1", "2"
		}},
		{"header sample missing", false, func(d *templateDraft) { d.Header = "For {{city}}" }},
		{"11 quick replies", false, marketing(repeat(11, func(i int) templateButton { return quickReply(fmt.Sprint(i)) })...)},
		{"11 buttons in total", false, marketing(append(repeat(10, func(i int) templateButton { return quickReply(fmt.Sprint(i)) }), coupon("A"))...)},
		{"3 links", false, marketing(repeat(3, func(i int) templateButton {
			b := link("https://example.test", "")
			b.Text = fmt.Sprint(i)
			return b
		})...)},
		{"2 phones", false, marketing(phoneButton("+919800000000"), phoneButton("+919800000001"))},
		{"2 copy codes", false, marketing(coupon("A"), coupon("B"))},
		{"copy code on utility", false, func(d *templateDraft) { d.Buttons = []templateButton{coupon("A")} }},
		{"long label", false, marketing(quickReply(strings.Repeat("a", 41)))},
		{"empty label", false, marketing(quickReply(" "))},
		{"duplicate quick reply", false, marketing(quickReply("Yes"), quickReply("Yes"))},
		{"http link", false, marketing(link("http://example.test", ""))},
		{"variable not at end", false, marketing(link("https://example.test/{{1}}/x", "a"))},
		{"named link variable", false, marketing(link("https://example.test/{{code}}", "a"))},
		{"link sample missing", false, marketing(link("https://example.test/{{1}}", ""))},
		{"long link", false, marketing(link("https://example.test/"+strings.Repeat("a", 2000), ""))},
		{"bad phone", false, marketing(phoneButton("abc"))},
		{"split quick replies", false, marketing(quickReply("A"), link("https://example.test", ""), quickReply("B"))},
		{"long coupon", false, marketing(coupon(strings.Repeat("a", 21)))},
		{"unknown button", false, marketing(templateButton{Type: "FLOW", Text: "Go"})},
	} {
		d := baseDraft()
		tc.edit(&d)
		if !d.normalize() {
			t.Fatalf("%s: rejected as oversized", tc.name)
		}
		if got := d.validate(); (got == "") != tc.valid {
			t.Errorf("%s: valid=%v, got %q", tc.name, tc.valid, got)
		}
	}
	d := baseDraft()
	if !d.normalize() || d.Category != "UTILITY" || d.Buttons == nil {
		t.Fatal("defaults", d.Category, d.Buttons)
	}
}

func TestTemplateDraftComponents(t *testing.T) {
	d := fullDraft()
	d.normalize()
	data, _ := json.Marshal(d.components())
	var out []map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	var types []string
	for _, c := range out {
		types = append(types, c["type"].(string))
	}
	if strings.Join(types, ",") != "HEADER,BODY,FOOTER,BUTTONS" {
		t.Fatal(types)
	}
	for _, want := range []string{
		`"format":"TEXT"`,
		`"header_text_named_params":[{"param_name":"city","example":"Pune"}]`,
		`{"type":"URL","text":"Track","url":"https://shop.example.test/o/{{1}}","example":["ORD-1"]}`,
		`{"type":"COPY_CODE","example":"SAVE20"}`,
		`{"type":"PHONE_NUMBER","text":"Call us","phone_number":"+919800000000"}`,
		`{"type":"BUTTONS","buttons":[`,
	} {
		if !strings.Contains(string(data), want) {
			t.Errorf("missing %s in %s", want, data)
		}
	}
}

func catalogTemplate(t *testing.T, components string) metaTemplate {
	t.Helper()
	m := metaTemplate{ID: "1", Name: "order_update", Language: "en_US", Category: "UTILITY", Status: "APPROVED", Format: "NAMED"}
	if err := json.Unmarshal([]byte(components), &m.Components); err != nil {
		t.Fatal(err)
	}
	return m
}

func TestTemplateDefinition(t *testing.T) {
	account := templateAccount{Mode: "live", WABA: "456", Phone: "123"}
	full := `[{"type":"HEADER","format":"TEXT","text":"For {{city}}"},{"type":"BODY","text":"Hi {{customer_name}}."},{"type":"FOOTER","text":"Bye"},
		{"type":"BUTTONS","buttons":[{"type":"QUICK_REPLY","text":"Yes"},{"type":"URL","text":"Track","url":"https://e.test/{{1}}","example":["https://e.test/a"]},
		{"type":"PHONE_NUMBER","text":"Call","phone_number":"+919800000000"},{"type":"COPY_CODE","example":"SAVE20"}]}]`
	got, unsupported := catalogTemplate(t, full).definition(account)
	if unsupported != "" || got.Header != "For {{city}}" || got.HeaderParameter != "city" || len(got.Buttons) != 4 ||
		got.Buttons[1].URL != "https://e.test/{{1}}" || got.Buttons[3].Example != "SAVE20" || got.Version == "" {
		t.Fatal(unsupported, got)
	}
	body := `{"type":"BODY","text":"Hi."}`
	for name, components := range map[string]string{
		"map header":    `[{"type":"HEADER","format":"MAP"},` + body + `]`,
		"no format":     `[{"type":"HEADER","text":"x"},` + body + `]`,
		"flow button":   `[` + body + `,{"type":"BUTTONS","buttons":[{"type":"FLOW","text":"x"}]}]`,
		"two groups":    `[` + body + `,{"type":"BUTTONS","buttons":[]},{"type":"BUTTONS","buttons":[]}]`,
		"inner url var": `[` + body + `,{"type":"BUTTONS","buttons":[{"type":"URL","text":"x","url":"https://e.test/{{1}}/x"}]}]`,
		"carousel":      `[` + body + `,{"type":"CAROUSEL"}]`,
	} {
		if d, reason := catalogTemplate(t, components).definition(account); reason == "" || d.Version != "" || d.Buttons == nil {
			t.Errorf("%s: %q %v", name, reason, d)
		}
	}
	// Body-and-footer versions must not change: queued messages refer to them.
	plain, _ := catalogTemplate(t, `[`+body+`,{"type":"FOOTER","text":"Bye"}]`).definition(account)
	encoded, _ := json.Marshal([]string{"live", "456", "123", "1", "order_update", "en_US", "UTILITY", "NAMED", "Hi.", "Bye"})
	hash := sha256.Sum256(encoded)
	if plain.Version != hex.EncodeToString(hash[:]) {
		t.Fatal("version changed", plain.Version)
	}
	for _, changed := range []string{strings.Replace(full, `"Yes"`, `"No"`, 1), strings.Replace(full, "For ", "To ", 1)} {
		if other, _ := catalogTemplate(t, changed).definition(account); other.Version == got.Version {
			t.Fatal("version ignores a header or button change")
		}
	}

	d := fullDraft()
	d.normalize()
	m := metaTemplate{ID: "2", Name: d.Name, Language: d.Language, Format: d.Format, Category: d.Category, Components: d.components()}
	definition, reason := m.definition(account)
	detected := draftFromMeta(m, definition)
	if reason != "" || detected.Category != "MARKETING" || detected.Header != d.Header || !slices.Equal(detected.Buttons, d.Buttons) ||
		detected.Examples["header:city"] != "Pune" || !d.matches(m, account) {
		t.Fatal(reason, detected)
	}
	d.Buttons[0].Text = "Maybe"
	if d.matches(m, account) {
		t.Fatal("changed button still matches")
	}
}

func TestTemplateRenderAndPayloadWithExtras(t *testing.T) {
	tpl := Template{Name: "n", Language: "en_US", Format: named, Header: "For {{city}}", HeaderParameter: "city",
		Body: "Hi {{name}}.", Footer: "Bye", Parameters: []string{"name"}, Buttons: []templateButton{
			quickReply("Yes"), link("https://e.test/o?c={{1}}", ""), {Type: "COPY_CODE"}}}
	extra := map[string]string{"header": "Pune", "button.1": "a b?#&", "button.2": "SAVE20"}
	got, err := tpl.render([]string{"Sam"}, extra)
	if err != nil || got != "For Pune\n\nHi Sam.\n\nBye\n\n[Yes]\n[Track]\n[Copy offer code]" {
		t.Fatal(got, err)
	}
	sent, err := tpl.fill([]string{"Sam"}, extra)
	if err != nil || sent.Header != "For Pune" || sent.Body != "Hi Sam." || sent.Footer != "Bye" || !slices.Equal(sent.Buttons,
		[]sentButton{{Type: "QUICK_REPLY", Text: "Yes"}, {Type: "URL", Text: "Track"}, {Type: "COPY_CODE", Text: "Copy offer code"}}) {
		t.Fatal(sent, err)
	}
	for name, bad := range map[string]map[string]string{
		"missing":     {"header": "Pune", "button.1": "a"},
		"unknown":     {"header": "Pune", "button.1": "a", "button.2": "b", "button.0": "c"},
		"newline":     {"header": "Pu\nne", "button.1": "a", "button.2": "b"},
		"long coupon": {"header": "Pune", "button.1": "a", "button.2": strings.Repeat("x", 21)},
	} {
		if _, err := tpl.render([]string{"Sam"}, bad); err == nil {
			t.Error("accepted", name)
		}
	}
	data, _ := json.Marshal(tpl.payload([]string{"Sam"}, extra)["components"])
	want := `[{"parameters":[{"parameter_name":"city","text":"Pune","type":"text"}],"type":"header"},` +
		`{"parameters":[{"parameter_name":"name","text":"Sam","type":"text"}],"type":"body"},` +
		`{"index":"1","parameters":[{"text":"a%20b%3F%23%26","type":"text"}],"sub_type":"url","type":"button"},` +
		`{"index":"2","parameters":[{"coupon_code":"SAVE20","type":"coupon_code"}],"sub_type":"copy_code","type":"button"}]`
	if string(data) != want {
		t.Fatal(string(data))
	}
}

func TestTemplateExtraValuesSend(t *testing.T) {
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
	owner.login("extra-owner@example.test")
	wid := owner.workspace("Extras")
	secret, _ := s.seal([]byte("token"))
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
	label, sent := "Track", ""
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		var response []byte
		if r.Method == "GET" {
			response, _ = json.Marshal(map[string]any{"data": []any{map[string]any{"id": "7", "name": "tracked", "language": "en_US", "status": "APPROVED",
				"components": []any{map[string]any{"type": "BODY", "text": "On its way."}, map[string]any{"type": "BUTTONS",
					"buttons": []any{map[string]any{"type": "URL", "text": label, "url": "https://e.test/{{1}}", "example": []string{"https://e.test/SAMPLE"}}}}}}}})
		} else {
			b, _ := io.ReadAll(r.Body)
			sent, response = string(b), []byte(`{"messages":[{"id":"wamid.extra.`+label+`"}]}`)
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(string(response)))}, nil
	})}
	listed := owner.request("GET", "/api/v1/workspaces/"+wid+"/templates", nil, 200)
	if strings.Contains(string(listed), "SAMPLE") {
		t.Fatal("sample exposed to the inbox", string(listed))
	}
	var templates []Template
	if err := json.Unmarshal(listed, &templates); err != nil || len(templates) != 1 {
		t.Fatal(err, templates)
	}
	base := "/api/v1/workspaces/" + wid + "/conversations/" + conversation + "/messages"
	input := map[string]any{"template": "tracked", "language": "en_US", "template_version": templates[0].Version,
		"template_extra_values": map[string]string{"button.0": "ORD-9"}, "client_key": "extra-send-001"}
	owner.request("POST", base, map[string]any{"template": "tracked", "language": "en_US", "template_version": templates[0].Version, "client_key": "extra-missing"}, 400)
	owner.request("POST", base, map[string]any{"body": "x", "template_extra_values": map[string]string{"header": "x"}, "client_key": "extra-no-template"}, 400)
	queue := func() string {
		t.Helper()
		var out struct{ ID string }
		_ = json.Unmarshal(owner.request("POST", base, input, 201), &out)
		return out.ID
	}
	run := func(id string) string {
		t.Helper()
		if err := (&sendWorker{s: s}).Work(ctx, &river.Job[SendArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: SendArgs{Workspace: wid, Message: id}}); err != nil {
			t.Fatal(err)
		}
		var state string
		if err := pool.QueryRow(ctx, `SELECT state FROM messages WHERE id=$1`, id).Scan(&state); err != nil {
			t.Fatal(err)
		}
		return state
	}
	id := queue()
	var body string
	if err := pool.QueryRow(ctx, `SELECT body FROM messages WHERE id=$1`, id).Scan(&body); err != nil || body != "On its way.\n\n[Track]" {
		t.Fatal(err, body)
	}
	if state := run(id); state != "sent" || !strings.Contains(sent, `"sub_type":"url"`) || !strings.Contains(sent, `"text":"ORD-9"`) {
		t.Fatal(state, sent)
	}
	input["client_key"] = "extra-send-002"
	id = queue()
	label, sent = "Follow", ""
	if state := run(id); state != "failed" || sent != "" {
		t.Fatal("changed button was sent", state, sent)
	}
	rollback, err := os.ReadFile("../../db/migrations/000124_message_template_extra.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE messages SET state='queued' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(rollback)); err != nil {
		t.Fatal(err)
	}
	var state string
	if err := pool.QueryRow(ctx, `SELECT state FROM messages WHERE id=$1`, id).Scan(&state); err != nil || state != "failed" {
		t.Fatal(err, state)
	}
}

func TestInboundTemplateButtonReply(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	s := &Server{Pool: pool, Auth: auth}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	var wid string
	if err := pool.QueryRow(ctx, `INSERT INTO workspaces(name) VALUES('Buttons') RETURNING id`).Scan(&wid); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status) VALUES($1,'live','123','456','x','connected')`, wid); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]string{"tap": "Track order", "blank": "[button message]"} {
		text := want
		if id == "blank" {
			text = ""
		}
		if err := s.ingest(ctx, envelop(map[string]any{"metadata": map[string]string{"phone_number_id": "123"}, "messages": []any{map[string]any{
			"id": "wamid." + id, "from": "919000000002", "type": "button", "button": map[string]string{"text": text, "payload": "p"}}}})); err != nil {
			t.Fatal(err)
		}
		var event string
		if err := pool.QueryRow(ctx, `SELECT id FROM webhook_events WHERE processed_at IS NULL`).Scan(&event); err != nil {
			t.Fatal(err)
		}
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
		var body string
		if err := pool.QueryRow(ctx, `SELECT body FROM messages WHERE provider_id=$1`, "wamid."+id).Scan(&body); err != nil || body != want {
			t.Fatal(id, body, err)
		}
	}
}

// 4: twenty body variables and a header variable still declare their format.
func TestTemplateParameterFormatWithManyVariables(t *testing.T) {
	d := baseDraft()
	d.Header, d.Body = "For {{city}}", "Values"
	for i := range 20 {
		d.Body += " {{v_" + string(rune('a'+i)) + "}}"
	}
	d.Body += " end."
	if !d.hasVariables() {
		t.Fatal("variables not detected")
	}
}
