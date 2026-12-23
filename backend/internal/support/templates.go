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

	"github.com/jackc/pgx/v5"
)

type Template struct {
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
	templateVariable   = regexp.MustCompile(`\{\{([1-9][0-9]?|[a-z_]+)\}\}`)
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
	if len(parameters) > 20 || strings.Contains(remaining, "{{") || strings.Contains(remaining, "}}") {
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

func (t Template) render(values []string) (string, error) {
	format := t.Format
	if format == "" {
		format = positional
	}
	parameters, valid := templateFields(t.Body, format)
	if !valid {
		return "", fmt.Errorf("Template has unsupported parameter placeholders")
	}
	if len(values) != len(parameters) {
		return "", fmt.Errorf("Provide all %d template values", len(parameters))
	}
	for _, value := range values {
		if !templateValueValid(value) {
			return "", fmt.Errorf("Template values must be nonempty single lines of at most 1024 bytes")
		}
	}
	body := templateVariable.ReplaceAllStringFunc(t.Body, func(token string) string {
		return values[slices.Index(parameters, token[2:len(token)-2])]
	})
	if t.Footer != "" {
		body += "\n\n" + t.Footer
	}
	if len(body) > 4096 {
		return "", fmt.Errorf("Rendered template exceeds 4096 bytes")
	}
	return body, nil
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

func (t Template) payload(values []string) map[string]any {
	payload := map[string]any{"name": t.Name, "language": map[string]string{"code": t.Language}}
	if len(values) > 0 {
		parameters := make([]map[string]string, 0, len(values))
		for i, value := range values {
			p := map[string]string{"type": "text", "text": value}
			if t.Format == named {
				p["parameter_name"] = t.Parameters[i]
			}
			parameters = append(parameters, p)
		}
		payload["components"] = []map[string]any{{"type": "body", "parameters": parameters}}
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
	t := Template{Name: m.Name, Language: m.Language, Format: strings.ToUpper(m.Format), Category: m.Category, Simulated: a.Mode == "fake", Parameters: []string{}}
	if t.Format == "" {
		t.Format = positional
	}
	var bodies, footers int
	reason := ""
	for _, c := range m.Components {
		switch strings.ToUpper(c.Type) {
		case "BODY":
			t.Body = c.Text
			bodies++
		case "FOOTER":
			t.Footer = c.Text
			footers++
		default:
			reason = "Only templates with a text body and optional footer can be sent from the inbox."
		}
	}
	fields, ok := templateFields(t.Body, t.Format)
	if bodies != 1 || footers > 1 || t.Body == "" || len(t.Body)+len(t.Footer) > 4096 ||
		strings.Contains(t.Footer, "{{") || !ok {
		reason = "This template contains an unsupported text definition."
	}
	if reason == "" {
		t.Parameters = fields
		// Bind the preview to the account, provider record and visible definition.
		encoded, _ := json.Marshal([]string{a.Mode, a.WABA, a.Phone, m.ID, t.Name, t.Language, t.Category, t.Format, t.Body, t.Footer})
		hash := sha256.Sum256(encoded)
		t.Version = hex.EncodeToString(hash[:])
	}
	return t, reason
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
				templates = append(templates, definition)
			}
		}
	}
	return templates, nil
}

func (s *Server) validateQueuedTemplate(ctx context.Context, workspace string, account templateAccount, name, language, version, body string, saved []byte) (Template, []string, error) {
	templates, err := s.approvedTemplates(ctx, workspace, account)
	if err != nil {
		var pe providerError
		if errors.Is(err, templateConnection) || (errors.As(err, &pe) && pe.permissions()) {
			return Template{}, nil, sendPolicyError(templateCatalogError(err) + " Choose a template after access is restored.")
		}
		return Template{}, nil, err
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
		rendered, err := t.render(values)
		if err == nil && rendered == body {
			return t, values, nil
		}
	}
	return Template{}, nil, templateChanged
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
	respond(w, 200, templates)
}
