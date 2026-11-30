package support

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestLiveConnectionProviderContract(t *testing.T) {
	for _, scenario := range []string{"success", "paged", "wrong_account", "expired", "rate_limit", "timeout", "missing_data", "bad_json", "not_subscribed"} {
		t.Run(scenario, func(t *testing.T) {
			calls := 0
			s := &Server{GraphVersion: "v24.0"}
			s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.URL.Host != "graph.facebook.com" || r.Header.Get("Authorization") != "Bearer secret-test-token-123456" {
					t.Fatal("unexpected provider destination or authorization")
				}
				status, body := 200, `{"data":[{"id":"123","display_phone_number":"+1 202-555-0199"}]}`
				if r.Method == "POST" {
					if r.URL.Path != "/v24.0/456/subscribed_apps" {
						t.Fatal(r.URL.Path)
					}
					body = `{"success":true}`
					if scenario == "not_subscribed" {
						body = `{"success":false}`
					}
				} else {
					if r.URL.Path != "/v24.0/456/phone_numbers" {
						t.Fatal(r.URL.Path)
					}
					switch scenario {
					case "wrong_account":
						body = `{"data":[{"id":"999"}]}`
					case "expired":
						status, body = 401, `{"error":{"message":"secret-test-token-123456"}}`
					case "rate_limit":
						status = 429
					case "timeout":
						return nil, errors.New("provider unavailable secret-test-token-123456")
					case "missing_data":
						body = `{}`
					case "bad_json":
						body = `not json`
					case "paged":
						if r.URL.Query().Get("after") == "" {
							body = `{"data":[],"paging":{"next":"https://untrusted.invalid/?access_token=secret","cursors":{"after":"cursor & next"}}}`
						} else if r.URL.Query().Get("after") != "cursor & next" {
							t.Fatal("cursor was not encoded")
						}
					}
				}
				return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
			})}
			display, err := s.verifyLiveConnection(context.Background(), "123", "456", "secret-test-token-123456")
			if scenario == "success" || scenario == "paged" {
				if display != "+1 202-555-0199" {
					t.Fatal("provider display number lost", display)
				}
				if err != nil {
					t.Fatal(err)
				}
				want := 2
				if scenario == "paged" {
					want = 3
				}
				if calls != want {
					t.Fatal(calls)
				}
				return
			}
			if err == nil {
				t.Fatal("invalid provider outcome accepted")
			}
			if scenario != "not_subscribed" && calls != 1 {
				t.Fatal("subscribed after invalid phone verification")
			}
			recorder := httptest.NewRecorder()
			connectionProblem(recorder, err)
			if recorder.Code < 400 || strings.Contains(recorder.Body.String(), "secret-test-token") {
				t.Fatal("provider failure leaked secrets or reported success")
			}
			if scenario == "rate_limit" && recorder.Header().Get("Retry-After") != "60" {
				t.Fatal("missing retry guidance")
			}
		})
	}
}

func TestConnectionReadinessAndPersistence(t *testing.T) {
	pool := database(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, Origin: "https://support.example.test", GraphVersion: "v24.0", AppSecret: "app-secret", VerifyToken: "verify-secret"}
	calls, reject, rejectSubscription := 0, false, false
	s.HTTPClient = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		body := `{"data":[{"id":"123","display_phone_number":"+1 202-555-0199"}]}`
		if reject {
			body = `{"data":[]}`
		} else if r.Method == "POST" {
			body = `{"success":true}`
			if rejectSubscription {
				body = `{"success":false}`
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("owner@example.test")
	wid := owner.workspace("Meta readiness")
	base := "/api/v1/workspaces/" + wid + "/connection"
	(&testClient{t: t, url: server.URL}).request("GET", base+"/setup", nil, 401)
	var setup connectionSetup
	json.Unmarshal(owner.request("GET", base+"/setup", nil, 200), &setup)
	if !setup.Ready || len(setup.Checks) != 5 || calls != 0 {
		t.Fatal(setup, calls)
	}
	agent := &testClient{t: t, url: server.URL}
	agent.login("agent@example.test")
	_, err := pool.Exec(context.Background(), `INSERT INTO workspace_members(workspace_id,user_id,email,role) SELECT $1,id,email,'agent' FROM users WHERE email='agent@example.test'`, wid)
	if err != nil {
		t.Fatal(err)
	}
	agent.request("GET", base+"/setup", nil, 403)
	agent.request("PUT", base, map[string]string{"mode": "live"}, 403)
	outsider := &testClient{t: t, url: server.URL}
	outsider.login("outside@example.test")
	outsider.request("GET", base+"/setup", nil, 403)
	input := map[string]string{"mode": "live", "phone_id": "123", "waba_id": "456", "token": "secret-test-token-123456"}
	s.AppSecret = ""
	owner.request("PUT", base, input, 409)
	if calls != 0 {
		t.Fatal("called Meta with incomplete config")
	}
	s.AppSecret = "app-secret"
	owner.request("PUT", base, input, 204)
	var progress onboardingProgress
	json.Unmarshal(owner.request("GET", "/api/v1/workspaces/"+wid+"/onboarding", nil, 200), &progress)
	if progress.BusinessNumber != "+1 202-555-0199" || progress.ContactURL != "https://wa.me/12025550199" || progress.FirstMessageReceived {
		t.Fatal(progress)
	}
	var encrypted []byte
	if err := pool.QueryRow(context.Background(), `SELECT secret FROM connections WHERE workspace_id=$1`, wid).Scan(&encrypted); err != nil {
		t.Fatal(err)
	}
	plain, err := s.unseal(encrypted)
	if err != nil || string(plain) != input["token"] || strings.Contains(string(encrypted), input["token"]) {
		t.Fatal("credentials were not stored encrypted")
	}
	reject = true
	input["token"] = "a-different-secret-token"
	owner.request("PUT", base, input, 422)
	var after []byte
	pool.QueryRow(context.Background(), `SELECT secret FROM connections WHERE workspace_id=$1`, wid).Scan(&after)
	if string(after) != string(encrypted) {
		t.Fatal("failed reconnection changed credentials")
	}
	reject = false
	rejectSubscription = true
	owner.request("PUT", base, input, 502)
	if err := pool.QueryRow(context.Background(), `SELECT secret FROM connections WHERE workspace_id=$1`, wid).Scan(&after); err != nil {
		t.Fatal(err)
	}
	if string(after) != string(encrypted) {
		t.Fatal("unconfirmed subscription changed credentials")
	}
	rejectSubscription = false
	other := owner.workspace("Second workspace")
	owner.request("PUT", "/api/v1/workspaces/"+other+"/connection", input, 409)
	s.Local = true
	owner.request("PUT", base, input, 409)
	json.Unmarshal(owner.request("GET", base+"/setup", nil, 200), &setup)
	if setup.Ready || !setup.Local {
		t.Fatal("local mode advertised live eligibility")
	}
	if strings.Contains(string(owner.request("GET", base, nil, 200)), input["token"]) {
		t.Fatal("connection status leaked token")
	}
}
