package support

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type Template struct {
	// HeaderFormat is IMAGE, VIDEO or DOCUMENT for a file header, or LOCATION.
	HeaderFormat    string `json:"header_format,omitempty"`
	SampleMedia     string `json:"sample_media_id,omitempty"`
	headerMedia     string
	Name            string           `json:"name"`
	Language        string           `json:"language"`
	Header          string           `json:"header"`
	HeaderParameter string           `json:"header_parameter"`
	Body            string           `json:"body"`
	Footer          string           `json:"footer"`
	Buttons         []templateButton `json:"buttons"`
	Parameters      []string         `json:"parameters"`
	Format          string           `json:"parameter_format"`
	Category        string           `json:"category"`
	Version         string           `json:"version"`
	Simulated       bool             `json:"simulated"`
	// Hints are the reviewer samples of numbered variables, which say nothing
	// about themselves. The inbox shows them as placeholders and never sends them.
	Hints map[string]string `json:"hints,omitempty"`
	// Place is where a location header usually points, keyed as extra values are.
	Place map[string]string `json:"usual_place,omitempty"`
}

type templateButton struct {
	Type    string `json:"type"` // QUICK_REPLY, URL, PHONE_NUMBER, COPY_CODE
	Text    string `json:"text,omitempty"`
	URL     string `json:"url,omitempty"`
	Phone   string `json:"phone_number,omitempty"`
	Example string `json:"example,omitempty"` // URL variable or coupon sample
}

const (
	positional = "POSITIONAL"
	named      = "NAMED"
)

var (
	templateVariable   = regexp.MustCompile(`\{\{([1-9][0-9]{0,2}|[a-z_]+)\}\}`)
	templateName       = regexp.MustCompile(`^[a-z0-9_]{1,512}$`)
	templateLanguage   = regexp.MustCompile(`^[a-z]{2,3}(?:_[A-Z]{2})?$`)
	templateConnection = errors.New("Connect WhatsApp before fetching templates")
	templateChanged    = sendPolicyError("Template changed or is no longer approved. Choose a template and send a new reply.")
)

func templateParameters(body string) ([]string, bool) {
	return templateFields(body, positional)
}

func templateFields(body, format string) ([]string, bool) {
	if format != positional && format != named {
		return nil, false
	}
	parameters := []string{}
	for _, match := range templateVariable.FindAllStringSubmatch(body, -1) {
		field := match[1]
		if (field[0] >= '1' && field[0] <= '9') != (format == positional) {
			return nil, false
		}
		if !slices.Contains(parameters, field) {
			parameters = append(parameters, field)
		}
	}
	remaining := templateVariable.ReplaceAllString(body, "")
	if strings.Contains(remaining, "{{") || strings.Contains(remaining, "}}") {
		return nil, false
	}
	if format == positional {
		for i := range parameters {
			if !slices.Contains(parameters, strconv.Itoa(i+1)) {
				return nil, false
			}
		}
		for i := range parameters {
			parameters[i] = strconv.Itoa(i + 1)
		}
	}
	return parameters, true
}

// extraFields names the header and button values a send must supply.
func (t Template) extraFields() []string {
	fields := []string{}
	if t.HeaderFormat == locationHeader {
		fields = append(fields, placeFields...)
	}
	if t.HeaderParameter != "" {
		fields = append(fields, "header")
	}
	for i, b := range t.Buttons {
		if b.dynamicLink() || b.Type == "COPY_CODE" {
			fields = append(fields, "button."+strconv.Itoa(i))
		}
	}
	return fields
}

// sentTemplate holds the parts of a template with their values filled in.
type sentTemplate struct {
	Place   *sentPlace   `json:"place,omitempty"`
	Header  string       `json:"header"`
	Body    string       `json:"body"`
	Footer  string       `json:"footer"`
	Buttons []sentButton `json:"buttons"`
}

type sentPlace struct {
	Name    string `json:"name"`
	Address string `json:"address"`
}

type sentButton struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

// text is the whole message as plain text.
func (m sentTemplate) text() string {
	body := m.Body
	if m.Header != "" {
		body = m.Header + "\n\n" + body
	}
	if m.Place != nil {
		body = m.Place.Name + "\n" + m.Place.Address + "\n\n" + body
	}
	if m.Footer != "" {
		body += "\n\n" + m.Footer
	}
	for i, b := range m.Buttons {
		if i == 0 {
			body += "\n"
		}
		body += "\n[" + b.Text + "]"
	}
	return body
}

func (t Template) render(values []string, extra map[string]string) (string, error) {
	sent, err := t.fill(values, extra)
	if err != nil {
		return "", err
	}
	return sent.text(), nil
}

func (t Template) fill(values []string, extra map[string]string) (sentTemplate, error) {
	format := t.Format
	if format == "" {
		format = positional
	}
	parameters, valid := templateFields(t.Body, format)
	if !valid {
		return sentTemplate{}, fmt.Errorf("Template has unsupported parameter placeholders")
	}
	if len(values) != len(parameters) {
		return sentTemplate{}, fmt.Errorf("Provide all %d template values", len(parameters))
	}
	for _, value := range values {
		if !templateValueValid(value) {
			return sentTemplate{}, fmt.Errorf("Template values must be nonempty single lines of at most 1024 bytes")
		}
	}
	required := t.extraFields()
	if len(extra) != len(required) {
		return sentTemplate{}, fmt.Errorf("Provide all header and button values")
	}
	for _, field := range required {
		if !templateValueValid(extra[field]) {
			return sentTemplate{}, fmt.Errorf("Header and button values must be nonempty single lines of at most 1024 bytes")
		}
	}
	body := templateVariable.ReplaceAllStringFunc(t.Body, func(token string) string {
		return values[slices.Index(parameters, token[2:len(token)-2])]
	})
	sent := sentTemplate{Body: body, Footer: t.Footer, Buttons: []sentButton{},
		Header: templateVariable.ReplaceAllLiteralString(t.Header, extra["header"])}
	if t.HeaderFormat == locationHeader {
		if _, _, ok := mapPosition(extra[placePosition]); !ok {
			return sentTemplate{}, fmt.Errorf("Enter the map position as latitude, longitude, such as 9.9312, 76.2673")
		}
		sent.Place = &sentPlace{Name: extra[placeName], Address: extra[placeAddress]}
	}
	for i, b := range t.Buttons {
		label := b.Text
		if b.Type == "COPY_CODE" {
			label = "Copy offer code"
			if utf8.RuneCountInString(extra["button."+strconv.Itoa(i)]) > 20 {
				return sentTemplate{}, fmt.Errorf("A coupon code can be at most 20 characters")
			}
		}
		sent.Buttons = append(sent.Buttons, sentButton{Type: b.Type, Text: label})
	}
	if len(sent.text()) > 4096 {
		return sentTemplate{}, fmt.Errorf("Rendered template exceeds 4096 bytes")
	}
	return sent, nil
}

func templateValueValid(value string) bool {
	return strings.TrimSpace(value) != "" && len(value) <= 1024 && !strings.ContainsAny(value, "\r\n\t\x00")
}

func (t Template) orderedValues(values []string, namedValues map[string]string) ([]string, error) {
	if t.Format == named {
		if len(values) > 0 || len(namedValues) != len(t.Parameters) {
			return nil, fmt.Errorf("Provide values for all named template fields")
		}
		ordered := make([]string, 0, len(t.Parameters))
		for _, field := range t.Parameters {
			value, ok := namedValues[field]
			if !ok {
				return nil, fmt.Errorf("Provide a template value for %s", field)
			}
			ordered = append(ordered, value)
		}
		return ordered, nil
	}
	if len(namedValues) > 0 {
		return nil, fmt.Errorf("This template requires positional values")
	}
	return values, nil
}

func (t Template) payload(values []string, extra map[string]string) map[string]any {
	payload := map[string]any{"name": t.Name, "language": map[string]string{"code": t.Language}}
	text := func(value, name string) map[string]string {
		p := map[string]string{"type": "text", "text": value}
		if t.Format == named && name != "" {
			p["parameter_name"] = name
		}
		return p
	}
	components := []map[string]any{}
	if t.HeaderFormat == locationHeader {
		latitude, longitude, _ := mapPosition(extra[placePosition])
		place := map[string]string{"latitude": latitude, "longitude": longitude, "name": extra[placeName], "address": extra[placeAddress]}
		components = append(components, map[string]any{"type": "header", "parameters": []map[string]any{{"type": "location", "location": place}}})
	}
	if t.HeaderFormat != "" && t.headerMedia != "" {
		kind := strings.ToLower(t.HeaderFormat)
		file := map[string]string{"id": t.headerMedia}
		if kind == "document" {
			file["filename"] = "document.pdf"
		}
		components = append(components, map[string]any{"type": "header", "parameters": []map[string]any{{"type": kind, kind: file}}})
	}
	if t.HeaderParameter != "" {
		components = append(components, map[string]any{"type": "header", "parameters": []map[string]string{text(extra["header"], t.HeaderParameter)}})
	}
	if len(values) > 0 {
		parameters := make([]map[string]string, 0, len(values))
		for i, value := range values {
			name := ""
			if t.Format == named {
				name = t.Parameters[i]
			}
			parameters = append(parameters, text(value, name))
		}
		components = append(components, map[string]any{"type": "body", "parameters": parameters})
	}
	for i, b := range t.Buttons {
		index := strconv.Itoa(i)
		value := extra["button."+index]
		switch {
		case b.dynamicLink():
			// Meta appends the text to the link, so it must already be encoded.
			encoded := strings.ReplaceAll(url.QueryEscape(value), "+", "%20")
			components = append(components, map[string]any{"type": "button", "sub_type": "url", "index": index,
				"parameters": []map[string]string{text(encoded, "")}})
		case b.Type == "COPY_CODE":
			components = append(components, map[string]any{"type": "button", "sub_type": "copy_code", "index": index,
				"parameters": []map[string]string{{"type": "coupon_code", "coupon_code": value}}})
		}
	}
	if len(components) > 0 {
		payload["components"] = components
	}
	return payload
}

type templateAccount struct {
	Mode, WABA, Phone string
	Secret            []byte
}

type templateQueryer interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func readTemplateAccount(ctx context.Context, db templateQueryer, workspace string, lock bool) (templateAccount, error) {
	var a templateAccount
	query := "SELECT mode,waba_id,phone_id,secret FROM connections WHERE workspace_id=$1 AND status='connected'"
	if lock {
		query += " FOR SHARE"
	}
	err := db.QueryRow(ctx, query, workspace).Scan(&a.Mode, &a.WABA, &a.Phone, &a.Secret)
	if errors.Is(err, pgx.ErrNoRows) {
		return a, templateConnection
	}
	return a, err
}

type templateExample struct {
	Name  string `json:"param_name"`
	Value string `json:"example"`
}

type templateComponent struct {
	Type    string                    `json:"type"`
	Format  string                    `json:"format,omitempty"`
	Text    string                    `json:"text,omitempty"`
	Example *templateComponentExample `json:"example,omitempty"`
	Buttons []metaButton              `json:"buttons,omitempty"`
}

// metaButton is Meta's shape. Its example is a list for links and a string or
// a list for coupon codes.
type metaButton struct {
	Type    string          `json:"type"`
	Text    string          `json:"text,omitempty"`
	URL     string          `json:"url,omitempty"`
	Phone   string          `json:"phone_number,omitempty"`
	Example json.RawMessage `json:"example,omitempty"`
}

type templateComponentExample struct {
	HeaderHandle     []string          `json:"header_handle,omitempty"`
	Named            []templateExample `json:"body_text_named_params,omitempty"`
	Positional       json.RawMessage   `json:"body_text,omitempty"`
	HeaderNamed      []templateExample `json:"header_text_named_params,omitempty"`
	HeaderPositional []string          `json:"header_text,omitempty"`
}

type metaTemplate struct {
	ID         string              `json:"id"`
	Name       string              `json:"name"`
	Language   string              `json:"language"`
	Status     string              `json:"status"`
	Category   string              `json:"category"`
	Rejection  string              `json:"rejected_reason"`
	Format     string              `json:"parameter_format,omitempty"`
	Components []templateComponent `json:"components"`
}

func (m metaTemplate) definition(a templateAccount) (Template, string) {
	t := Template{Name: m.Name, Language: m.Language, Format: strings.ToUpper(m.Format), Category: m.Category, Simulated: a.Mode == "fake", Parameters: []string{}, Buttons: []templateButton{}}
	if t.Format == "" {
		t.Format = positional
	}
	var bodies, footers, headers, buttonGroups int
	reason := ""
	const unsupported = "This template has a part the inbox cannot send yet."
	for _, c := range m.Components {
		switch strings.ToUpper(c.Type) {
		case "BODY":
			t.Body = c.Text
			bodies++
		case "FOOTER":
			t.Footer = c.Text
			footers++
		case "HEADER":
			headers++
			format := strings.ToUpper(c.Format)
			if _, media := templateMedia[format]; media || format == locationHeader {
				t.HeaderFormat = format
				continue
			}
			t.Header = c.Text
			if format != "TEXT" || c.Text == "" {
				reason = unsupported
			}
		case "BUTTONS":
			buttonGroups++
			for _, b := range c.Buttons {
				button, ok := b.button()
				if !ok {
					reason = unsupported
				}
				t.Buttons = append(t.Buttons, button)
			}
		default:
			reason = unsupported
		}
	}
	fields, ok := templateFields(t.Body, t.Format)
	headerFields, headerOK := templateFields(t.Header, t.Format)
	if bodies != 1 || footers > 1 || headers > 1 || buttonGroups > 1 || len(t.Buttons) > 10 || t.Body == "" ||
		len(t.Header)+len(t.Body)+len(t.Footer) > 4096 || strings.Contains(t.Footer, "{{") || !ok ||
		!headerOK || len(headerFields) > 1 {
		reason = "This template contains an unsupported text definition."
	}
	if reason == "" {
		t.Parameters = fields
		if len(headerFields) == 1 {
			t.HeaderParameter = headerFields[0]
		}
		// Bind the preview to the account, provider record and visible definition.
		parts := []string{a.Mode, a.WABA, a.Phone, m.ID, t.Name, t.Language, t.Category, t.Format, t.Body, t.Footer}
		// Added only when present, so versions of plainer templates never change.
		if t.Header != "" || len(t.Buttons) > 0 {
			parts = append(parts, t.Header)
			for _, b := range t.Buttons {
				parts = append(parts, b.Type, b.Text, b.URL, b.Phone)
			}
		}
		if t.HeaderFormat != "" {
			parts = append(parts, "media-header", t.HeaderFormat)
		}
		encoded, _ := json.Marshal(parts)
		hash := sha256.Sum256(encoded)
		t.Version = hex.EncodeToString(hash[:])
	}
	return t, reason
}

// button reads Meta's shape. It reports false for kinds the inbox cannot send.
func (b metaButton) button() (templateButton, bool) {
	out := templateButton{Type: strings.ToUpper(b.Type), Text: b.Text, URL: b.URL, Phone: b.Phone}
	var list []string
	var single string
	if json.Unmarshal(b.Example, &list) == nil && len(list) > 0 {
		out.Example = list[0]
	} else if json.Unmarshal(b.Example, &single) == nil {
		out.Example = single
	}
	if _, known := buttonLimits[out.Type]; !known {
		return out, false
	}
	if out.Type == "COPY_CODE" {
		out.Text = "" // Meta supplies its own label.
	}
	if out.dynamicLink() {
		base, found := strings.CutSuffix(out.URL, "{{1}}")
		if !found || strings.Contains(base, "{{") {
			return out, false
		}
		// Meta may echo the whole example link rather than the variable part.
		out.Example = strings.TrimPrefix(out.Example, base)
	} else if out.Type == "URL" {
		out.Example = ""
	}
	return out, true
}

func (s *Server) templateCatalog(ctx context.Context, workspace string, a templateAccount) ([]metaTemplate, error) {
	if a.Mode == "fake" && s.Local {
		return s.simulatedTemplateCatalog(ctx, workspace, a)
	}
	if a.Mode != "live" || !digits(a.WABA) {
		return nil, templateConnection
	}
	token, err := s.unseal(a.Secret)
	if err != nil {
		return nil, err
	}
	return s.metaTemplateCatalog(ctx, a.WABA, string(token))
}

func (s *Server) metaTemplateCatalog(ctx context.Context, waba, token string) ([]metaTemplate, error) {
	q := url.Values{
		"fields": {"id,name,language,status,category,rejected_reason,parameter_format,components"},
		"limit":  {"100"},
	}
	result := []metaTemplate{}
	seen := map[string]bool{}
	for {
		var page struct {
			Data   *[]metaTemplate
			Paging struct {
				Next    string
				Cursors struct{ After string }
			}
		}
		if err := s.graph(ctx, "GET", waba+"/message_templates?"+q.Encode(), token, nil, "", &page); err != nil {
			return nil, err
		}
		if page.Data == nil {
			return nil, errors.New("Meta returned an incomplete template catalog")
		}
		result = append(result, *page.Data...)
		if page.Paging.Next == "" {
			return result, nil
		}
		// Use the cursor with our own Graph URL. Never follow a provider URL
		// that might include credentials or point to a different account.
		after := page.Paging.Cursors.After
		if after == "" || seen[after] || len(seen) >= 1000 {
			return nil, errors.New("Meta returned invalid template pagination")
		}
		seen[after] = true
		q.Set("after", after)
	}
}

func (s *Server) approvedTemplates(ctx context.Context, workspace string, a templateAccount) ([]Template, error) {
	rows, err := s.templateCatalog(ctx, workspace, a)
	if err != nil {
		return nil, err
	}
	templates := []Template{}
	for _, m := range rows {
		if m.Status == "APPROVED" {
			if definition, unsupported := m.definition(a); unsupported == "" {
				// Samples are for reviewers; they are never sent to a chat.
				for i := range definition.Buttons {
					definition.Buttons[i].Example = ""
				}
				if definition.Format == positional {
					definition.Hints = draftFromMeta(m, definition).Examples
				}
				templates = append(templates, definition)
			}
		}
	}
	return templates, nil
}

func (s *Server) validateQueuedTemplate(ctx context.Context, workspace string, account templateAccount, name, language, version, body string, saved, savedExtra []byte) (Template, []string, map[string]string, error) {
	templates, err := s.approvedTemplates(ctx, workspace, account)
	if err != nil {
		var pe providerError
		if errors.Is(err, templateConnection) || (errors.As(err, &pe) && pe.permissions()) {
			return Template{}, nil, nil, sendPolicyError(templateCatalogError(err) + " Choose a template after access is restored.")
		}
		return Template{}, nil, nil, err
	}
	var extra map[string]string
	if len(savedExtra) > 0 && json.Unmarshal(savedExtra, &extra) != nil {
		return Template{}, nil, nil, templateChanged
	}
	for _, t := range templates {
		if t.Name != name || t.Language != language || ((version != "" || t.Format == named) && t.Version != version) {
			continue
		}
		var values []string
		var namedValues map[string]string
		if t.Format == named {
			err = json.Unmarshal(saved, &namedValues)
		} else {
			err = json.Unmarshal(saved, &values)
		}
		if err != nil {
			break
		}
		values, err = t.orderedValues(values, namedValues)
		if err != nil {
			break
		}
		rendered, err := t.render(values, extra)
		if err == nil && rendered == body {
			return t, values, extra, nil
		}
	}
	return Template{}, nil, nil, templateChanged
}

func templateCatalogError(err error) string {
	if errors.Is(err, templateConnection) {
		return "Connect WhatsApp to load the template catalog."
	}
	var pe providerError
	if errors.As(err, &pe) && pe.permissions() {
		return "Meta denied template access. Check the WhatsApp Business Account and whatsapp_business_management permission."
	}
	return "Could not refresh the WhatsApp template catalog. Try again."
}

func (s *Server) templates(w http.ResponseWriter, r *http.Request, a actor) {
	account, err := readTemplateAccount(r.Context(), s.Pool, a.Workspace, false)
	if errors.Is(err, templateConnection) {
		respond(w, 200, []Template{})
		return
	}
	if fail(w, err) {
		return
	}
	templates, err := s.approvedTemplates(r.Context(), a.Workspace, account)
	if err != nil {
		problem(w, 503, templateCatalogError(err))
		return
	}
	if fail(w, s.setTemplateSamples(r.Context(), a.Workspace, templates)) {
		return
	}
	choices, err := s.templateChoices(r.Context(), a.Workspace, account, templates)
	if fail(w, err) {
		return
	}
	respond(w, 200, choices)
}

// templateChoice adds what the inbox needs to group and suggest a template.
type templateChoice struct {
	Template
	Purpose string `json:"purpose,omitempty"`
	// Uses counts this workspace's sends, so the inbox can suggest the usual ones.
	Uses int `json:"uses"`
}

func (s *Server) templateChoices(ctx context.Context, workspace string, a templateAccount, templates []Template) ([]templateChoice, error) {
	type key struct{ name, language string }
	purposes, uses := map[key]string{}, map[key]int{}
	var k key
	var purpose string
	rows, err := s.Pool.Query(ctx, `SELECT DISTINCT ON (1,2) a.definition->>'name',a.definition->>'language',coalesce(d.definition->>'purpose','')
		FROM whatsapp_template_attempts a JOIN whatsapp_template_drafts d ON d.workspace_id=a.workspace_id AND d.id=a.draft_id
		WHERE a.workspace_id=$1 AND a.mode=$2 AND a.waba_id=$3 AND a.state='submitted' ORDER BY 1,2,a.started_at DESC`, workspace, a.Mode, a.WABA)
	if err != nil {
		return nil, err
	}
	if _, err = pgx.ForEachRow(rows, []any{&k.name, &k.language, &purpose}, func() error {
		purposes[k] = purpose
		return nil
	}); err != nil {
		return nil, err
	}
	var count int
	// Practice sends in the simulator say nothing about a live number's habits.
	rows, err = s.Pool.Query(ctx, `SELECT template_name,template_language,count(*) FROM messages
		WHERE workspace_id=$1 AND direction='outbound' AND template_name<>'' AND connection_mode=$2 AND state<>'failed' GROUP BY 1,2`, workspace, a.Mode)
	if err != nil {
		return nil, err
	}
	if _, err = pgx.ForEachRow(rows, []any{&k.name, &k.language, &count}, func() error {
		uses[k] = count
		return nil
	}); err != nil {
		return nil, err
	}
	choices := make([]templateChoice, 0, len(templates))
	for _, t := range templates {
		k := key{t.Name, t.Language}
		choices = append(choices, templateChoice{Template: t, Purpose: purposes[k], Uses: uses[k]})
	}
	return choices, nil
}
