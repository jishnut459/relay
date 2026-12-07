package support

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

var metaNumericID = regexp.MustCompile(`^[0-9]+$`)
var registrationPIN = regexp.MustCompile(`^[0-9]{6}$`)

// registerSignupPhone registers a verified phone using the customer's PIN.
// Callers must establish phone ownership before invoking this provider mutation.
func (s *Server) registerSignupPhone(ctx context.Context, phone, token, pin string) error {
	if !metaNumericID.MatchString(phone) || token == "" || !registrationPIN.MatchString(pin) {
		return errors.New("invalid phone registration parameters")
	}
	body, err := json.Marshal(struct {
		Product string `json:"messaging_product"`
		PIN     string `json:"pin"`
	}{Product: "whatsapp", PIN: pin})
	if err != nil {
		return err
	}
	var result struct {
		Success bool `json:"success"`
	}
	if err := s.graph(ctx, "POST", phone+"/register", token, body, "application/json", &result); err != nil {
		return err
	}
	if !result.Success {
		return errIncompleteMeta
	}
	return nil
}

var errSignupPermission = errors.New("Meta signup token does not authorize the selected account")
var errSignupCallback = errors.New("Meta webhook callback override does not match this deployment")

func validSignupCode(code string) bool {
	return len(code) <= 4096 && strings.IndexFunc(code, func(r rune) bool { return r <= ' ' || r >= 127 }) < 0
}

func (s *Server) signupToken(ctx context.Context, code string) (string, error) {
	query := url.Values{"client_id": {s.MetaAppID}, "client_secret": {s.AppSecret}, "code": {code}}
	var result struct {
		Token string `json:"access_token"`
	}
	err := s.graph(ctx, "GET", "oauth/access_token?"+query.Encode(), "", nil, "", &result)
	if err != nil {
		return "", err
	}
	if result.Token == "" || !validSignupCode(result.Token) {
		return "", errIncompleteMeta
	}
	return result.Token, nil
}

func (s *Server) verifySignupAssets(ctx context.Context, a *signupAttempt, token string) (string, error) {
	var result struct {
		Data struct {
			AppID  string `json:"app_id"`
			Valid  bool   `json:"is_valid"`
			Grants []struct {
				Scope   string   `json:"scope"`
				Targets []string `json:"target_ids"`
			} `json:"granular_scopes"`
		} `json:"data"`
	}
	if err := s.graph(ctx, "GET", "debug_token?input_token="+url.QueryEscape(token), s.MetaAppID+"|"+s.AppSecret, nil, "", &result); err != nil {
		return "", err
	}
	var authorized string
	var messaging []string
	for _, grant := range result.Data.Grants {
		switch grant.Scope {
		case "whatsapp_business_management":
			// Meta returns the WABA most recently authorized through signup first.
			if len(grant.Targets) > 0 {
				authorized = grant.Targets[0]
			}
		case "whatsapp_business_messaging":
			messaging = append(messaging, grant.Targets...)
		}
	}
	if !result.Data.Valid || result.Data.AppID != s.MetaAppID || !digits(authorized) ||
		!slices.Contains(messaging, authorized) ||
		(len(a.accounts) == 0 && a.waba != authorized) ||
		(len(a.accounts) != 0 && !slices.Contains(a.accounts, authorized)) {
		return "", errSignupPermission
	}
	a.waba = authorized
	return s.verifyPhoneAccount(ctx, a.phone, a.waba, token)
}

func (s *Server) signupSubscribed(ctx context.Context, waba, token string) (bool, error) {
	path := waba + "/subscribed_apps"
	for page := 0; page < 10; page++ {
		var result struct {
			Data []struct {
				App struct {
					ID string `json:"id"`
				} `json:"whatsapp_business_api_data"`
				Override string `json:"override_callback_uri"`
			} `json:"data"`
			Paging struct {
				Next    string `json:"next"`
				Cursors struct {
					After string `json:"after"`
				} `json:"cursors"`
			} `json:"paging"`
		}
		if err := s.graph(ctx, "GET", path, token, nil, "", &result); err != nil {
			return false, err
		}
		if result.Data == nil {
			return false, errIncompleteMeta
		}
		for _, app := range result.Data {
			if app.App.ID == s.MetaAppID {
				if app.Override != "" && app.Override != s.Origin+"/webhooks/meta" {
					return false, errSignupCallback
				}
				return true, nil
			}
		}
		if result.Paging.Next == "" {
			return false, nil
		}
		after := result.Paging.Cursors.After
		if after == "" || len(after) > 2048 {
			break
		}
		path = waba + "/subscribed_apps?after=" + url.QueryEscape(after)
	}
	return false, errIncompleteMeta
}

func (s *Server) ensureSignupSubscription(ctx context.Context, a signupAttempt, token string) error {
	subscribed, err := s.signupSubscribed(ctx, a.waba, token)
	if err != nil || subscribed {
		return err
	}
	if err = s.subscribeSignupAccount(ctx, a.waba, token); err != nil {
		return err
	}
	subscribed, err = s.signupSubscribed(ctx, a.waba, token)
	if err == nil && !subscribed {
		return errIncompleteMeta
	}
	return err
}

func (s *Server) signupPhoneStatus(ctx context.Context, phone, token string) (string, error) {
	var result struct {
		ID       string `json:"id"`
		Status   string `json:"status"`
		Platform string `json:"platform_type"`
	}
	if err := s.graph(ctx, "GET", phone+"?fields=status,platform_type", token, nil, "", &result); err != nil {
		return "", err
	}
	if result.ID != phone || result.Status == "" {
		return "", errIncompleteMeta
	}
	if result.Status == "CONNECTED" && result.Platform != "CLOUD_API" {
		return "unsupported", nil
	}
	return result.Status, nil
}

func setSignupState(ctx context.Context, db *pgxpool.Conn, a *signupAttempt, state string) error {
	result, err := db.Exec(ctx, `UPDATE embedded_signup_attempts SET state=$2,
		secret=CASE WHEN $2='restart' THEN NULL ELSE secret END
		WHERE id=$1 AND expires_at>now()`, a.ID, state)
	if err == nil && result.RowsAffected() == 0 {
		return errors.New("signup attempt no longer active")
	}
	if err == nil {
		a.State = state
	}
	return err
}

func (s *Server) signupProviderProblem(w http.ResponseWriter, ctx context.Context, db *pgxpool.Conn, a signupAttempt, err error) {
	var rejected providerError
	switch {
	case errors.Is(err, errPhoneAccount), errors.Is(err, errSignupPermission),
		errors.As(err, &rejected) && rejected.permissions():
		if !fail(w, setSignupState(ctx, db, &a, "restart")) {
			problem(w, 422, "Meta did not authorize the selected account and phone. Start again and grant both WhatsApp permissions.")
		}
	case errors.Is(err, errSignupCallback):
		problem(w, 409, "This account sends webhooks to another URL. Ask your Meta administrator to review the callback in WhatsApp Manager.")
	default:
		w.Header().Set("Retry-After", "60")
		problem(w, 503, "Meta has not confirmed setup. Wait a minute, then check the connection again.")
	}
}

func (s *Server) finishSignupProvider(w http.ResponseWriter, ctx context.Context, db *pgxpool.Conn, a *signupAttempt, token, pin string, alreadyLinked bool) bool {
	if a.Type == "coexistence" || len(a.accounts) != 0 {
		var status struct {
			ID       string `json:"id"`
			Platform string `json:"platform_type"`
			OnApp    bool   `json:"is_on_biz_app"`
		}
		if err := s.graph(ctx, "GET", a.phone+"?fields=platform_type,is_on_biz_app", token, nil, "", &status); err != nil {
			s.signupProviderProblem(w, ctx, db, *a, err)
			return false
		}
		if status.ID != a.phone || status.OnApp != (a.Type == "coexistence") ||
			(status.OnApp && status.Platform != "CLOUD_API") {
			problem(w, 409, "Meta has not confirmed the signup type for this number. Check the number and try again.")
			return false
		}
	}
	if a.Type == "coexistence" {
		if err := s.ensureSignupSubscription(ctx, *a, token); err != nil {
			s.signupProviderProblem(w, ctx, db, *a, err)
			return false
		}
		if a.State != "registered" && fail(w, setSignupState(ctx, db, a, "registered")) {
			return false
		}
		return true
	}
	status, err := s.signupPhoneStatus(ctx, a.phone, token)
	if err != nil {
		s.signupProviderProblem(w, ctx, db, *a, err)
		return false
	}
	switch status {
	case "CONNECTED":
		if (a.State == "pending" || a.State == "needs_pin") && !alreadyLinked {
			if !fail(w, setSignupState(ctx, db, a, "restart")) {
				problem(w, 422, "This number is already registered. Choose a new dedicated number or use supported manual connection settings.")
			}
			return false
		}
	case "PENDING", "DISCONNECTED":
		if a.State == "registered" {
			problem(w, 409, "Meta accepted registration and is still preparing the number. Check its status again shortly.")
			return false
		}
		if a.State == "registering" {
			// A negative status may reflect propagation delay. Require an
			// explicit new PIN submission after this read, never a blind replay.
			if pin == "" && fail(w, setSignupState(ctx, db, a, "retry_registration")) {
				return false
			}
			problem(w, 409, "Meta has not confirmed the previous registration. Check WhatsApp Manager, then re-enter your PIN to retry if the number is still unregistered.")
			return false
		}
		if pin == "" {
			if a.State == "pending" && len(a.accounts) != 0 {
				if !fail(w, setSignupState(ctx, db, a, "needs_pin")) {
					respond(w, 200, a.public())
				}
				return false
			}
			if a.State == "retry_registration" {
				problem(w, 409, "Meta still reports the phone as unregistered. Check WhatsApp Manager before re-entering your PIN.")
				return false
			}
			problem(w, 400, "Enter your six-digit PIN to register the phone.")
			return false
		}
	default:
		problem(w, 409, "This number is unavailable for registration. Review its status in WhatsApp Manager.")
		return false
	}
	if err = s.ensureSignupSubscription(ctx, *a, token); err != nil {
		s.signupProviderProblem(w, ctx, db, *a, err)
		return false
	}
	if status != "CONNECTED" {
		previous := a.State
		if fail(w, setSignupState(ctx, db, a, "registering")) {
			return false
		}
		if err = s.registerSignupPhone(ctx, a.phone, token, pin); err != nil {
			var rejection providerError
			if errors.As(err, &rejection) && rejection.status >= 400 && rejection.status < 500 && rejection.status != 408 && rejection.code != 133016 && !rejection.permissions() {
				if !fail(w, setSignupState(ctx, db, a, previous)) {
					problem(w, 422, "Meta declined registration. Check your PIN and number in WhatsApp Manager, then try again.")
				}
			} else {
				s.signupProviderProblem(w, ctx, db, *a, err)
			}
			return false
		}
	}
	if a.State != "registered" && fail(w, setSignupState(ctx, db, a, "registered")) {
		return false
	}
	if status == "CONNECTED" {
		return true
	}
	status, err = s.signupPhoneStatus(ctx, a.phone, token)
	if err != nil {
		s.signupProviderProblem(w, ctx, db, *a, err)
		return false
	}
	if status != "CONNECTED" {
		problem(w, 409, "Meta accepted registration and is still preparing the number. Check its status again shortly.")
		return false
	}
	return true
}
