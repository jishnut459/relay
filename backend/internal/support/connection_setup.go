package support

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"time"
)

type setupCheck struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Ready bool   `json:"ready"`
}
type connectionSetup struct {
	Local       bool         `json:"local"`
	Ready       bool         `json:"ready"`
	SignupReady bool         `json:"signup_ready"`
	Checks      []setupCheck `json:"checks"`
}

// This describes server configuration, not Meta approval or account eligibility.
// No secrets or provider requests are involved.
func (s *Server) liveSetup() connectionSetup {
	origin, err := url.Parse(s.Origin)
	secure := err == nil && origin.Scheme == "https" && origin.Host != "" && origin.User == nil && origin.Path == "" && origin.RawQuery == "" && origin.Fragment == ""
	checks := []setupCheck{
		{"secure_origin", "Secure application URL", secure},
		{"credential_encryption", "Credential encryption", !s.Local && len(s.Key) == 32},
		{"meta_app", "Meta app secret", s.AppSecret != ""},
		{"webhook_verification", "Webhook verification token", s.VerifyToken != ""},
		{"graph_version", "Graph API version configured", graphVersion.MatchString(s.GraphVersion)},
	}
	ready := !s.Local
	for _, c := range checks {
		ready = ready && c.Ready
	}
	return connectionSetup{Local: s.Local, Ready: ready, SignupReady: ready && digits(s.MetaAppID) && digits(s.MetaSignupConfigID), Checks: checks}
}
func (s *Server) setup(w http.ResponseWriter, r *http.Request, a actor) {
	respond(w, 200, s.liveSetup())
}

var errPhoneAccount = errors.New("phone does not belong to account")
var errIncompleteMeta = errors.New("incomplete Meta response")

func (s *Server) verifyLiveConnection(ctx context.Context, phone, waba, token string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	display, err := s.verifyPhoneAccount(ctx, phone, waba, token)
	if err != nil {
		return "", err
	}
	return display, s.subscribeSignupAccount(ctx, waba, token)
}

func (s *Server) verifyPhoneAccount(ctx context.Context, phone, waba, token string) (string, error) {
	// Enumerate only the chosen WABA. A token may have access to unrelated phones;
	// being able to read a phone by ID alone does not establish account membership.
	path := waba + "/phone_numbers?fields=id,display_phone_number&limit=100"
	found := false
	displayPhone := ""
	for page := 0; page < 10; page++ {
		var phones struct {
			Data []struct {
				ID           string `json:"id"`
				DisplayPhone string `json:"display_phone_number"`
			} `json:"data"`
			Paging struct {
				Next    string `json:"next"`
				Cursors struct {
					After string `json:"after"`
				} `json:"cursors"`
			} `json:"paging"`
		}
		if err := s.graph(ctx, "GET", path, token, nil, "", &phones); err != nil {
			return "", err
		}
		if phones.Data == nil {
			return "", errIncompleteMeta
		}
		for _, p := range phones.Data {
			if p.ID == phone {
				found = true
				displayPhone = p.DisplayPhone
				break
			}
		}
		if found {
			break
		}
		if phones.Paging.Next == "" {
			return "", errPhoneAccount
		}
		after := phones.Paging.Cursors.After
		if after == "" || len(after) > 2048 {
			return "", errIncompleteMeta
		}
		// Never follow an arbitrary next URL with a credential-bearing request.
		path = waba + "/phone_numbers?fields=id,display_phone_number&limit=100&after=" + url.QueryEscape(after)
	}
	if !found {
		return "", errPhoneAccount
	}
	return displayPhone, nil
}

func (s *Server) subscribeSignupAccount(ctx context.Context, waba, token string) error {
	var subscribed struct {
		Success bool `json:"success"`
	}
	if err := s.graph(ctx, "POST", waba+"/subscribed_apps", token, []byte(`{}`), "application/json", &subscribed); err != nil {
		return err
	}
	if !subscribed.Success {
		return errIncompleteMeta
	}
	return nil
}

func connectionProblem(w http.ResponseWriter, err error) {
	var pe providerError
	switch {
	case errors.Is(err, errPhoneAccount):
		problem(w, 422, "The phone number was not found in this WhatsApp business account. Check both IDs.")
	case errors.As(err, &pe) && (pe.status == 400 || pe.status == 401 || pe.status == 403 || pe.status == 404):
		problem(w, 422, "Meta rejected the account details or access token. Check the IDs, token validity and WhatsApp permissions.")
	case errors.As(err, &pe) && pe.status == 429:
		w.Header().Set("Retry-After", "60")
		problem(w, 503, "Meta is temporarily rate limiting connections. Wait a minute and try again.")
	case errors.Is(err, errIncompleteMeta):
		problem(w, 502, "Meta did not confirm the account or webhook subscription. Your connection has not been changed.")
	default:
		problem(w, 503, "Meta could not be reached or returned an unexpected response. Your connection has not been changed; try again shortly.")
	}
}
