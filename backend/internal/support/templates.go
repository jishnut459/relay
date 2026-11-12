package support

import (
	"context"
	"net/http"
	"strings"
)

type Template struct {
	Name     string `json:"name"`
	Language string `json:"language"`
	Body     string `json:"body"`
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
		return []Template{{Name: "hello_world", Language: "en_US", Body: "Hello! Thank you for contacting our business. How may we help?"}}, nil
	}
	token, e := s.unseal(secret)
	if e != nil {
		return nil, e
	}
	var out struct {
		Data []struct {
			Name, Language, Status string
			Components             []struct{ Type, Text string }
		}
	}
	if e = s.graph(ctx, "GET", waba+"/message_templates?fields=name,language,status,components&limit=100", string(token), nil, "", &out); e != nil {
		return nil, e
	}
	templates := []Template{}
	for _, t := range out.Data {
		if t.Status != "APPROVED" {
			continue
		}
		body := ""
		supported := true
		for _, c := range t.Components {
			if c.Type == "BODY" {
				body = c.Text
			}
			if strings.Contains(c.Text, "{{") || c.Type == "BUTTONS" || c.Type == "HEADER" {
				supported = false
			}
		}
		if supported && body != "" {
			templates = append(templates, Template{Name: t.Name, Language: t.Language, Body: body})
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
