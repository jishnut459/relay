package identity

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/mail"
	"strings"
	"time"
)

const SessionCookie = "session"

type HTTPHandler struct {
	store   *Store
	limiter *RateLimiter
	// emailLimiter bounds how often one address can be sent a signup email.
	emailLimiter *RateLimiter
	Local        bool
	Origin       string
	SMTP         string
	Mailer       *Mailer
}

func NewHTTPHandler(store *Store) *HTTPHandler {
	return &HTTPHandler{store: store, limiter: NewRateLimiter(20, time.Minute), emailLimiter: NewRateLimiter(3, 15*time.Minute)}
}
func (h *HTTPHandler) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/v1/auth/signup", h.signup)
	mux.HandleFunc("POST /api/v1/auth/signup/confirm", h.confirmSignup)
	mux.HandleFunc("POST /api/v1/auth/signup/invite", h.inviteSignup)
	mux.HandleFunc("POST /api/v1/auth/login", h.login)
	mux.HandleFunc("POST /api/v1/auth/logout", h.logout)
	mux.HandleFunc("GET /api/v1/auth/session", h.session)
	mux.HandleFunc("POST /api/v1/auth/password-reset", h.passwordReset)
	mux.HandleFunc("POST /api/v1/auth/password-reset/confirm", h.confirmReset)
}
func Problem(w http.ResponseWriter, status int, detail string) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"type": "about:blank", "title": http.StatusText(status), "status": status, "detail": detail})
}
func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func Decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		Problem(w, 415, "Use application/json")
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	defer r.Body.Close()
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(&struct{}{}) != io.EOF {
		Problem(w, 400, "Invalid JSON request")
		return false
	}
	return true
}
func Protect(origin string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Method != "GET" && r.Method != "HEAD" && !strings.HasPrefix(r.URL.Path, "/webhooks/") {
			if r.Header.Get("Origin") != origin || r.Header.Get("X-CSRF") != "1" {
				Problem(w, 403, "Same-origin request required")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
func (h *HTTPHandler) limited(w http.ResponseWriter, r *http.Request) bool {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if host == "" {
		host = r.RemoteAddr
	}
	if !h.limiter.Allow(host, time.Now()) {
		w.Header().Set("Retry-After", "60")
		Problem(w, 429, "Try again shortly")
		return true
	}
	return false
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func validEmail(s string) bool {
	a, e := mail.ParseAddress(s)
	return e == nil && a.Address == s && len(s) <= 254
}

// signup only emails a link. The account is created once the link holder sets a
// password, and the response never says whether the address already has one.
func (h *HTTPHandler) signup(w http.ResponseWriter, r *http.Request) {
	if h.limited(w, r) {
		return
	}
	var in struct {
		Email string `json:"email"`
	}
	if !Decode(w, r, &in) {
		return
	}
	in.Email = NormalizeEmail(in.Email)
	if !validEmail(in.Email) {
		Problem(w, 400, "Enter a valid email address")
		return
	}
	if !h.emailLimiter.Allow(in.Email, time.Now()) {
		w.Header().Set("Retry-After", "900")
		Problem(w, 429, "Too many emails for this address. Try again in 15 minutes")
		return
	}
	exists, err := h.store.HasAccount(r.Context(), in.Email)
	if err != nil {
		Problem(w, 503, "Please retry later")
		return
	}
	send := func(email Email, err error) error {
		if err != nil {
			return err
		}
		return SendEmail(r.Context(), h.Mailer, h.Local, h.SMTP, in.Email, email)
	}
	if exists {
		err = send(existingAccountEmail(h.Origin))
	} else {
		err = h.store.StartSignup(r.Context(), in.Email, func(token string) error {
			return send(verificationEmail(h.Origin, token))
		})
	}
	if err != nil {
		Problem(w, 503, "Email delivery unavailable")
		return
	}
	w.WriteHeader(202)
}

type tokenPassword struct {
	Token    string `json:"token"`
	Password string `json:"password"`
}

func (h *HTTPHandler) confirmSignup(w http.ResponseWriter, r *http.Request) {
	h.finishSignup(w, r, h.store.ConfirmSignup, "This verification link is invalid or has expired")
}

func (h *HTTPHandler) inviteSignup(w http.ResponseWriter, r *http.Request) {
	h.finishSignup(w, r, h.store.SignupFromInvite, "This invitation link is invalid or has expired")
}

func (h *HTTPHandler) finishSignup(w http.ResponseWriter, r *http.Request, create func(context.Context, string, string) (string, error), invalid string) {
	if h.limited(w, r) {
		return
	}
	var in tokenPassword
	if !Decode(w, r, &in) {
		return
	}
	if !validateNewPassword(w, in.Password) {
		return
	}
	session, err := create(r.Context(), in.Token, in.Password)
	switch {
	case errors.Is(err, ErrInvalidToken):
		Problem(w, 400, invalid)
	case errors.Is(err, ErrAccountExists):
		Problem(w, 409, "An account already exists for this email. Sign in instead.")
	case err != nil:
		Problem(w, 503, "Please retry later")
	default:
		h.cookie(w, session, 30*86400)
		w.WriteHeader(204)
	}
}
func (h *HTTPHandler) cookie(w http.ResponseWriter, token string, max int) {
	http.SetCookie(w, &http.Cookie{Name: SessionCookie, Value: token, Path: "/", HttpOnly: true, Secure: !h.Local, SameSite: http.SameSiteLaxMode, MaxAge: max})
}
func (h *HTTPHandler) login(w http.ResponseWriter, r *http.Request) {
	if h.limited(w, r) {
		return
	}
	var in credentials
	if !Decode(w, r, &in) {
		return
	}
	if len(in.Password) > 72 || !validEmail(NormalizeEmail(in.Email)) {
		Problem(w, 401, "Invalid credentials")
		return
	}
	token, err := h.store.Login(r.Context(), in.Email, in.Password)
	if err != nil {
		Problem(w, 401, "Invalid credentials")
		return
	}
	h.cookie(w, token, 30*86400)
	w.WriteHeader(204)
}
func (h *HTTPHandler) Current(r *http.Request) (User, error) {
	c, err := r.Cookie(SessionCookie)
	if err != nil {
		return User{}, err
	}
	return h.store.Session(r.Context(), c.Value)
}
func (h *HTTPHandler) session(w http.ResponseWriter, r *http.Request) {
	u, err := h.Current(r)
	if err != nil {
		Problem(w, 401, "Sign in required")
		return
	}
	JSON(w, 200, u)
}
func (h *HTTPHandler) logout(w http.ResponseWriter, r *http.Request) {
	if c, e := r.Cookie(SessionCookie); e == nil {
		if h.store.Logout(r.Context(), c.Value) != nil {
			Problem(w, 503, "Please retry logout")
			return
		}
	}
	h.cookie(w, "", -1)
	w.WriteHeader(204)
}
func (h *HTTPHandler) passwordReset(w http.ResponseWriter, r *http.Request) {
	if h.limited(w, r) {
		return
	}
	var in struct {
		Email string `json:"email"`
	}
	if !Decode(w, r, &in) {
		return
	}
	if !validEmail(NormalizeEmail(in.Email)) {
		Problem(w, 400, "Invalid email")
		return
	}
	token, err := h.store.RequestReset(r.Context(), in.Email)
	if err != nil {
		Problem(w, 503, "Please retry later")
		return
	}
	if token != "" {
		email, err := passwordResetEmail(h.Origin, token)
		if err != nil || SendEmail(r.Context(), h.Mailer, h.Local, h.SMTP, NormalizeEmail(in.Email), email) != nil {
			Problem(w, 503, "Email delivery unavailable")
			return
		}
	}
	w.WriteHeader(202)
}
func (h *HTTPHandler) confirmReset(w http.ResponseWriter, r *http.Request) {
	if h.limited(w, r) {
		return
	}
	var in struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if !Decode(w, r, &in) {
		return
	}
	if !validateNewPassword(w, in.Password) {
		return
	}
	if h.store.Reset(r.Context(), in.Token, in.Password) != nil {
		Problem(w, 400, "This password reset link is invalid or has expired")
		return
	}
	h.cookie(w, "", -1)
	w.WriteHeader(204)
}

func validateNewPassword(w http.ResponseWriter, password string) bool {
	if detail := newPasswordError(password); detail != "" {
		Problem(w, http.StatusBadRequest, detail)
		return false
	}
	return true
}
