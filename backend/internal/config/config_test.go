package config

import (
	"errors"
	"testing"
)

func TestLoadUsesDefaultsAndValidatesDatabaseURL(t *testing.T) {
	cfg, err := Load(func(key string) string {
		if key == "DATABASE_URL" {
			return "postgres://user:secret@localhost:5432/app?sslmode=disable"
		}
		return ""
	})
	if err != nil {
		t.Fatal(err)
	}
	if cfg.APIAddr != ":8080" {
		t.Fatalf("APIAddr = %q", cfg.APIAddr)
	}
}

func TestLoadRejectsInvalidDatabaseURL(t *testing.T) {
	_, err := Load(func(string) string { return "not-a-url" })
	if !errors.Is(err, ErrInvalidDatabaseURL) {
		t.Fatalf("Load() error = %v, want %v", err, ErrInvalidDatabaseURL)
	}
}
