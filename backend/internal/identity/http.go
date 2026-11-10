package identity

import (
	"encoding/json"
	"net"
	"net/http"
	"time"
)

const SessionCookie = "session"

type HTTPHandler struct {
	store   *Store
	limiter *RateLimiter
}

func NewHTTPHandler(store *Store) *HTTPHandler {
	return &HTTPHandler{store: store, limiter: NewRateLimiter(10, time.Minute)}
}

func (h *HTTPHandler) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/v1/auth/signup", h.signup)
	mux.HandleFunc("POST /api/v1/auth/login", h.login)
	mux.HandleFunc("POST /api/v1/auth/logout", h.logout)
	mux.HandleFunc("POST /api/v1/auth/password-reset", h.passwordReset)
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (h *HTTPHandler) signup(w http.ResponseWriter, r *http.Request) {
	var input credentials
	if !decodeCredentials(w, r, &input) {
		return
	}
	if err := h.store.Register(r.Context(), input.Email, input.Password); err != nil {
		http.Error(w, "invalid registration", http.StatusBadRequest)
		return
	}
	w.WriteHeader(http.StatusCreated)
}

func (h *HTTPHandler) login(w http.ResponseWriter, r *http.Request) {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if !h.limiter.Allow(host, time.Now()) {
		http.Error(w, "too many requests", http.StatusTooManyRequests)
		return
	}
	var input credentials
	if !decodeCredentials(w, r, &input) {
		return
	}
	token, err := h.store.Login(r.Context(), input.Email, input.Password)
	if err != nil {
		http.Error(w, "invalid credentials", http.StatusUnauthorized)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: SessionCookie, Value: token, Path: "/", HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode, MaxAge: 30 * 24 * 60 * 60})
	w.WriteHeader(http.StatusNoContent)
}

func (h *HTTPHandler) logout(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(SessionCookie)
	if err == nil {
		_ = h.store.Logout(r.Context(), cookie.Value)
	}
	http.SetCookie(w, &http.Cookie{Name: SessionCookie, Value: "", Path: "/", HttpOnly: true, Secure: true, MaxAge: -1})
	w.WriteHeader(http.StatusNoContent)
}

func (h *HTTPHandler) passwordReset(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusAccepted)
}

func decodeCredentials(w http.ResponseWriter, r *http.Request, input *credentials) bool {
	defer r.Body.Close()
	if json.NewDecoder(r.Body).Decode(input) != nil || NormalizeEmail(input.Email) == "" || input.Password == "" {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return false
	}
	return true
}
