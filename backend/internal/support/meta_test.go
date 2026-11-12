package support

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestMetaHTTPAdapter(t *testing.T) {
	s := &Server{GraphVersion: "v24.0", HTTPClient: &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "graph.facebook.com" || r.URL.Path != "/v24.0/123/messages" || r.Method != "POST" || r.Header.Get("Authorization") != "Bearer test-token" {
			t.Fatalf("unexpected provider request: %s %s", r.Method, r.URL)
		}
		body, _ := io.ReadAll(r.Body)
		if !strings.Contains(string(body), `"messaging_product":"whatsapp"`) {
			t.Fatal(string(body))
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"messages":[{"id":"wamid.test"}]}`)), Header: make(http.Header)}, nil
	})}}
	var out struct{ Messages []struct{ ID string } }
	if e := s.graph(context.Background(), "POST", "123/messages", "test-token", []byte(`{"messaging_product":"whatsapp"}`), "application/json", &out); e != nil {
		t.Fatal(e)
	}
	if len(out.Messages) != 1 || out.Messages[0].ID != "wamid.test" {
		t.Fatal(out)
	}
	s.GraphVersion = "../../invalid"
	if s.graph(context.Background(), "GET", "123", "", nil, "", &out) == nil {
		t.Fatal("unvalidated graph version")
	}
}
func TestFakeRouteAbsentOutsideLocal(t *testing.T) {
	s := &Server{}
	mux := http.NewServeMux()
	s.Register(mux)
	r := httptest.NewRequest("POST", "/api/v1/workspaces/00000000-0000-0000-0000-000000000001/fake/inbound", nil)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != 404 {
		t.Fatal(w.Code)
	}
}
