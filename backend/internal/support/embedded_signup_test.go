package support

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestRegisterSignupPhone(t *testing.T) {
	requests := 0
	s := &Server{GraphVersion: "v24.0", HTTPClient: &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		requests++
		if r.URL.Host != "graph.facebook.com" || r.URL.Path != "/v24.0/123/register" || r.Method != http.MethodPost {
			t.Errorf("unexpected registration request: %s %s", r.Method, r.URL)
		}
		if r.Header.Get("Authorization") != "Bearer token" {
			t.Error("missing business token")
		}
		body, _ := io.ReadAll(r.Body)
		if string(body) != `{"messaging_product":"whatsapp","pin":"012345"}` {
			t.Error("incorrect registration payload")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"success":true}`)), Header: make(http.Header)}, nil
	})}}
	if err := s.registerSignupPhone(context.Background(), "123", "token", "012345"); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ phone, token, pin string }{
		{"../123", "token", "012345"}, {"123", "", "012345"}, {"123", "token", "12345a"},
	} {
		if err := s.registerSignupPhone(context.Background(), tc.phone, tc.token, tc.pin); err == nil {
			t.Error("accepted invalid registration parameters")
		}
	}
	if requests != 1 {
		t.Fatalf("invalid input reached Meta: %d requests", requests)
	}
}

func TestSignupMetaContractRejectsUnverifiedAssetsAndCallbacks(t *testing.T) {
	for _, name := range []string{"success", "other app", "missing messaging scope", "older business account", "wrong phone", "wrong callback", "unconfirmed callback"} {
		t.Run(name, func(t *testing.T) {
			appID, target, messaging, phone := "101", "201", "201", "301"
			if name == "other app" {
				appID = "999"
			}
			if name == "missing messaging scope" {
				messaging = "999"
			}
			if name == "older business account" {
				target = "999"
			}
			if name == "wrong phone" {
				phone = "999"
			}
			posted := false
			s := &Server{GraphVersion: "v24.0", MetaAppID: "101", AppSecret: "test-secret", Origin: "https://relay.example.test"}
			s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
				var body string
				switch r.Method + " " + r.URL.Path {
				case "GET /v24.0/debug_token":
					body = fmt.Sprintf(`{"data":{"is_valid":true,"app_id":%q,"granular_scopes":[{"scope":"whatsapp_business_management","target_ids":[%q,"201"]},{"scope":"whatsapp_business_messaging","target_ids":[%q]}]}}`, appID, target, messaging)
				case "GET /v24.0/201/phone_numbers":
					body = fmt.Sprintf(`{"data":[{"id":%q,"display_phone_number":"+1 202-555-0199"}]}`, phone)
				case "GET /v24.0/201/subscribed_apps":
					body = `{"data":[]}`
					if name == "wrong callback" {
						body = `{"data":[{"whatsapp_business_api_data":{"id":"101"},"override_callback_uri":"https://different.example.test/webhook"}]}`
					} else if posted && name != "unconfirmed callback" {
						body = `{"data":[{"whatsapp_business_api_data":{"id":"101"}}]}`
					}
				case "POST /v24.0/201/subscribed_apps":
					if posted {
						t.Error("duplicated subscription")
					}
					posted = true
					body = `{"success":true}`
				default:
					t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
			})}
			ctx := context.Background()
			a := signupAttempt{phone: "301", waba: "201"}
			display, err := s.verifySignupAssets(ctx, &a, "token")
			switch name {
			case "other app", "missing messaging scope", "older business account":
				if !errors.Is(err, errSignupPermission) {
					t.Fatalf("accepted unauthorized account: %v", err)
				}
				return
			case "wrong phone":
				if !errors.Is(err, errPhoneAccount) {
					t.Fatalf("accepted unauthorized phone: %v", err)
				}
				return
			}
			if err != nil || display != "+1 202-555-0199" {
				t.Fatal(display, err)
			}
			err = s.ensureSignupSubscription(ctx, a, "token")
			switch name {
			case "success":
				if err != nil || !posted {
					t.Fatal(err)
				}
			case "wrong callback":
				if !errors.Is(err, errSignupCallback) || posted {
					t.Fatal("wrong callback was accepted or replaced")
				}
			case "unconfirmed callback":
				if !errors.Is(err, errIncompleteMeta) || !posted {
					t.Fatal("unconfirmed subscription was accepted")
				}
			}
		})
	}
}

func TestRegisterSignupPhoneProviderFailures(t *testing.T) {
	for _, tc := range []struct {
		name           string
		status         int
		body           string
		transportError bool
	}{
		{"rejected", 403, `{"error":{"message":"sensitive provider detail"}}`, false},
		{"server error", 500, `{}`, false},
		{"not confirmed", 200, `{"success":false}`, false},
		{"missing confirmation", 200, `{}`, false},
		{"malformed", 200, `not json`, false},
		{"timeout", 0, ``, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			s := &Server{GraphVersion: "v24.0", HTTPClient: &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
				calls++
				if tc.transportError {
					return nil, errors.New("network failure")
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.body)), Header: make(http.Header)}, nil
			})}}
			if err := s.registerSignupPhone(context.Background(), "123", "token", "012345"); err == nil {
				t.Fatal("unconfirmed registration accepted")
			}
			if calls != 1 {
				t.Fatalf("expected one provider request, got %d", calls)
			}
		})
	}
}
