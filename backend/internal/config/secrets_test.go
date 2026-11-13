package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoadSecrets(t *testing.T) {
	for _, name := range []string{"DATABASE_URL", "CREDENTIAL_KEY", "META_APP_SECRET", "META_VERIFY_TOKEN", "SMTP_PASSWORD"} {
		t.Setenv(name, "")
		t.Setenv(name+"_FILE", "")
	}
	path := filepath.Join(t.TempDir(), "credential")
	if err := os.WriteFile(path, []byte("sensitive-value\r\n"), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CREDENTIAL_KEY_FILE", path)
	t.Setenv("SMTP_PASSWORD_FILE", path)
	if err := LoadSecrets(); err != nil {
		t.Fatal(err)
	}
	if os.Getenv("CREDENTIAL_KEY") != "sensitive-value" || os.Getenv("SMTP_PASSWORD") != "sensitive-value" {
		t.Fatal("secret not loaded")
	}
	if err := LoadSecrets(); err == nil || strings.Contains(err.Error(), "sensitive-value") {
		t.Fatal("conflicting sources must fail without exposing secrets")
	}
}

func TestReadSecretRejectsInvalidFiles(t *testing.T) {
	for _, body := range []string{"line\nbreak", "null\x00byte", strings.Repeat("x", 16385)} {
		path := filepath.Join(t.TempDir(), "secret")
		if err := os.WriteFile(path, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readSecret(path); err == nil {
			t.Fatal("invalid secret accepted")
		}
	}
	if _, err := readSecret(t.TempDir()); err == nil {
		t.Fatal("directory accepted")
	}
}

func TestLoadSecretsRedactsReadFailures(t *testing.T) {
	for _, name := range []string{"DATABASE_URL", "CREDENTIAL_KEY", "META_APP_SECRET", "META_VERIFY_TOKEN", "SMTP_PASSWORD"} {
		t.Setenv(name, "")
		t.Setenv(name+"_FILE", "")
	}
	t.Setenv("DATABASE_URL_FILE", filepath.Join(t.TempDir(), "private-path-that-must-not-be-logged"))
	if err := LoadSecrets(); err == nil || err.Error() != "cannot read DATABASE_URL_FILE" {
		t.Fatalf("unexpected error: %v", err)
	}
}
