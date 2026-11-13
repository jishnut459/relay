package support

import (
	"encoding/base64"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestRuntimeMailConfiguration(t *testing.T) {
	for key, value := range map[string]string{
		"APP_ENV": "production", "APP_ORIGIN": "https://support.example.test",
		"CREDENTIAL_KEY": base64.StdEncoding.EncodeToString(make([]byte, 32)),
		"SMTP_ADDR":      "mailpit:1025", "SMTP_MODE": "capture",
		"SMTP_FROM": "Support <help@example.test>", "SMTP_USERNAME": "", "SMTP_PASSWORD": "",
	} {
		t.Setenv(key, value)
	}
	auth := &identity.HTTPHandler{}
	server, err := FromEnv(nil, auth)
	if err != nil || auth.Mailer == nil || server.Mailer != auth.Mailer || server.Mailer.From != "Support <help@example.test>" {
		t.Fatal("identity and invitations must share the configured sender", err)
	}
	t.Setenv("SMTP_MODE", "none")
	if _, err := FromEnv(nil, auth); err == nil {
		t.Fatal("live API accepted plaintext SMTP")
	}
	worker, err := FromEnv(nil, nil)
	if err != nil || worker.Mailer != nil {
		t.Fatal("worker must not require mail configuration or credentials", err)
	}
}
