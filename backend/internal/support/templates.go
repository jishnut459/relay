package support

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

type Template struct {
	Name       string   `json:"name"`
	Language   string   `json:"language"`
	Body       string   `json:"body"`
	Footer     string   `json:"footer"`
	Parameters []string `json:"parameters"`
}

var templateVariable = regexp.MustCompile(`\{\{([1-9][0-9]?)\}\}`)

func templateParameters(body string) ([]string, bool) {
	seen := map[int]bool{}
	for _, m := range templateVariable.FindAllStringSubmatch(body, -1) {
		n, _ := strconv.Atoi(m[1])
		if n > 20 {
			return nil, false
		}
		seen[n] = true
	}
	remaining := templateVariable.ReplaceAllString(body, "")
	if strings.Contains(remaining, "{{") || strings.Contains(remaining, "}}") {
		return nil, false
	}
	parameters := []string{}
	for i := 1; i <= len(seen); i++ {
		if !seen[i] {
			return nil, false
		}
		parameters = append(parameters, strconv.Itoa(i))
	}
	return parameters, true
}

func (t Template) render(values []string) (string, error) {
	parameters, valid := templateParameters(t.Body)
	if !valid {
		return "", fmt.Errorf("Template has unsupported parameter placeholders")
	}
	if len(values) != len(parameters) {
		return "", fmt.Errorf("Provide all %d template values", len(parameters))
	}
	for _, value := range values {
		if strings.TrimSpace(value) == "" || len(value) > 1024 || strings.ContainsAny(value, "\r\n\t\x00") {
			return "", fmt.Errorf("Template values must be nonempty single lines of at most 1024 bytes")
		}
	}
	body := templateVariable.ReplaceAllStringFunc(t.Body, func(token string) string {
		n, _ := strconv.Atoi(templateVariable.FindStringSubmatch(token)[1])
		return values[n-1]
	})
	if t.Footer != "" {
		body += "\n\n" + t.Footer
	}
	if len(body) > 4096 {
		return "", fmt.Errorf("Rendered template exceeds 4096 bytes")
	}
	return body, nil
}

func templatePayload(name, language string, values []string) map[string]any {
	t := map[string]any{"name": name, "language": map[string]string{"code": language}}
	if len(values) > 0 {
		parameters := []map[string]string{}
		for _, v := range values {
			parameters = append(parameters, map[string]string{"type": "text", "text": v})
		}
		t["components"] = []map[string]any{{"type": "body", "parameters": parameters}}
	}
	return t
}

func (s *Server) approvedTemplates(ctx context.Context, workspace string) ([]Template, error) {
	var mode, waba, status string
	var secret []byte
	e := s.Pool.QueryRow(ctx, `SELECT mode,waba_id,secret,status FROM connections WHERE workspace_id=$1`, workspace).Scan(&mode, &waba, &secret, &status)
	if e != nil {
		return nil, e
	}
	if status != "connected" {
		return []Template{}, nil
	}
	if mode == "fake" && s.Local {
		return []Template{
			{Name: "hello_world", Language: "en_US", Body: "Hello! Thank you for contacting our business. How may we help?", Parameters: []string{}},
			{Name: "order_update", Language: "en_US", Body: "Hi {{1}}, your order {{2}} is on its way.", Parameters: []string{"1", "2"}},
		}, nil
	}
	token, e := s.unseal(secret)
	if e != nil {
		return nil, e
	}
	var out struct {
		Data []struct {
			Name, Language, Status string
			Format                 string `json:"parameter_format"`
			Components             []struct{ Type, Text string }
		}
	}
	if e = s.graph(ctx, "GET", waba+"/message_templates?fields=name,language,status,parameter_format,components&limit=100", string(token), nil, "", &out); e != nil {
		return nil, e
	}
	templates := []Template{}
	for _, t := range out.Data {
		if t.Status != "APPROVED" {
			continue
		}
		body, footer := "", ""
		supported := t.Format == "" || t.Format == "POSITIONAL"
		bodies := 0
		for _, c := range t.Components {
			if c.Type == "BODY" {
				body = c.Text
				bodies++
			}
			if c.Type == "FOOTER" {
				footer = c.Text
				if strings.Contains(c.Text, "{{") {
					supported = false
				}
			}
			if c.Type != "BODY" && c.Type != "FOOTER" {
				supported = false
			}
		}
		parameters, valid := templateParameters(body)
		if supported && valid && bodies == 1 && body != "" && len(body)+len(footer) <= 4096 {
			templates = append(templates, Template{Name: t.Name, Language: t.Language, Body: body, Footer: footer, Parameters: parameters})
		}
	}
	return templates, nil
}
func (s *Server) templates(w http.ResponseWriter, r *http.Request, a actor) {
	v, e := s.approvedTemplates(r.Context(), a.Workspace)
	if !fail(w, e) {
		respond(w, 200, v)
	}
}
