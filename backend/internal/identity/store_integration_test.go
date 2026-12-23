package identity

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"path/filepath"
	"testing"
)

// testDatabase creates a throwaway database with every migration applied.
func testDatabase(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL unset")
	}
	ctx := context.Background()
	admin, e := pgxpool.New(ctx, url)
	if e != nil {
		t.Fatal(e)
	}
	var b [8]byte
	rand.Read(b[:])
	name := "identity_test_" + hex.EncodeToString(b[:])
	if _, e = admin.Exec(ctx, "CREATE DATABASE "+name); e != nil {
		t.Fatal(e)
	}
	cfg, e := pgxpool.ParseConfig(url)
	if e != nil {
		t.Fatal(e)
	}
	cfg.ConnConfig.Database = name
	pool, e := pgxpool.NewWithConfig(ctx, cfg)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() {
		pool.Close()
		_, _ = admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)")
		admin.Close()
	})
	files, e := filepath.Glob("../../db/migrations/*.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	for _, f := range files {
		data, e := os.ReadFile(f)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = pool.Exec(ctx, string(data)); e != nil {
			t.Fatalf("%s: %v", f, e)
		}
	}
	return pool
}

func TestPersistedIdentity(t *testing.T) {
	ctx := context.Background()
	pool := testDatabase(t)
	var e error
	s := NewStore(pool)
	if e = s.Register(ctx, "owner@example.test", "Qa7-correct-horse-battery-staple"); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Login(ctx, "owner@example.test", "wrong-password"); e == nil {
		t.Fatal("wrong password accepted")
	}
	token, e := s.Login(ctx, "owner@example.test", "Qa7-correct-horse-battery-staple")
	if e != nil {
		t.Fatal(e)
	}
	u, e := s.Session(ctx, token)
	if e != nil || u.Email != "owner@example.test" {
		t.Fatal(u, e)
	}
	reset, e := s.RequestReset(ctx, "owner@example.test")
	if e != nil || reset == "" {
		t.Fatal(e)
	}
	if e = s.Reset(ctx, reset, "Qa7-changed-horse-battery-staple"); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Session(ctx, token); e == nil {
		t.Fatal("reset did not revoke session")
	}
	if s.Reset(ctx, reset, "Qa7-changed-horse-battery-staple") == nil {
		t.Fatal("reset replay succeeded")
	}
	token, e = s.Login(ctx, "owner@example.test", "Qa7-changed-horse-battery-staple")
	if e != nil {
		t.Fatal(e)
	}
	hash := HashSessionToken(token)
	pool.Exec(ctx, `UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1`, hash[:])
	if _, e = s.Session(ctx, token); e == nil {
		t.Fatal("expired session accepted")
	}
	token, e = s.Login(ctx, "owner@example.test", "Qa7-changed-horse-battery-staple")
	if e != nil {
		t.Fatal(e)
	}
	if e = s.Logout(ctx, token); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Session(ctx, token); e == nil {
		t.Fatal("revoked session accepted")
	}
	missing, e := s.RequestReset(ctx, "absent@example.test")
	if e != nil || missing != "" {
		t.Fatal("missing account reset", e)
	}
	reset, e = s.RequestReset(ctx, "owner@example.test")
	if e != nil {
		t.Fatal(e)
	}
	hash = HashSessionToken(reset)
	pool.Exec(ctx, `UPDATE password_resets SET expires_at=now()-interval '1 second' WHERE token_hash=$1`, hash[:])
	if s.Reset(ctx, reset, "Qa7-changed-horse-battery-staple") == nil {
		t.Fatal("expired reset accepted")
	}
}
