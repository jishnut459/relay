package identity

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRequestValidation(t *testing.T) {
	for _, body := range []string{`{}`, `{"email":"x","unknown":1}`, `{} {}`, strings.Repeat("x", (1<<20)+1)} {
		r := httptest.NewRequest("POST", "/", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		var in credentials
		if Decode(w, r, &in) && body != `{}` {
			t.Fatalf("accepted %q", body[:10])
		}
	}
}
func TestCSRF(t *testing.T) {
	h := Protect("http://localhost:3000", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	for _, tc := range []struct {
		origin, csrf string
		status       int
	}{{"", "", 403}, {"https://evil.test", "1", 403}, {"http://localhost:3000", "", 403}, {"http://localhost:3000", "1", 204}} {
		r := httptest.NewRequest("POST", "/api/v1/auth/logout", nil)
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-CSRF", tc.csrf)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Fatal(w.Code, tc.status)
		}
	}
}
func TestCookieSecurity(t *testing.T) {
	h := NewHTTPHandler(nil)
	w := httptest.NewRecorder()
	h.cookie(w, "secret", 60)
	c := w.Result().Cookies()[0]
	if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteLaxMode {
		t.Fatal(c)
	}
	h.Local = true
	w = httptest.NewRecorder()
	h.cookie(w, "secret", 60)
	if w.Result().Cookies()[0].Secure {
		t.Fatal("local cookie")
	}
}

func TestNewPasswordGuidance(t *testing.T) {
	for _, tc := range []struct {
		name, password, detail string
	}{
		{"short", "Abc1234", "Use at least 8 characters"},
		{"minimum", "Abc12345", ""},
		{"maximum", "Aa7b" + strings.Repeat("Ab7c", 17), ""},
		{"missing uppercase", "abcd1234", "Use at least one uppercase letter"},
		{"missing lowercase", "ABCD1234", "Use at least one uppercase letter"},
		{"missing number", "Abcdefgh", "Use at least one uppercase letter"},
		{"repeated character", "Abc111xy", "Avoid using the same character"},
		{"unicode lowercase and uppercase", "\u00c9tude12A", ""},
		{"over maximum with accented letters", strings.Repeat("\u00e9", 37), "Your password is too long"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			if got := validateNewPassword(w, tc.password); got != (tc.detail == "") {
				t.Fatalf("unexpected validation result: %v", got)
			}
			if tc.detail != "" && (w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), tc.detail)) {
				t.Fatalf("unexpected response: %d %s", w.Code, w.Body.String())
			}
		})
	}
}
