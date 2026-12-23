package identity

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

const testPassword = "Qa7-correct-horse-battery-staple"

func startSignup(t *testing.T, s *Store, email string) (token string) {
	t.Helper()
	if e := s.StartSignup(context.Background(), email, func(v string) error { token = v; return nil }); e != nil {
		t.Fatal(e)
	}
	return token
}

func count(t *testing.T, pool *pgxpool.Pool, query string) (n int) {
	t.Helper()
	if e := pool.QueryRow(context.Background(), query).Scan(&n); e != nil {
		t.Fatal(e)
	}
	return n
}

func TestConfirmSignup(t *testing.T) {
	pool := testDatabase(t)
	s := NewStore(pool)
	ctx := context.Background()
	token := startSignup(t, s, "New@Example.test")
	if count(t, pool, "SELECT count(*) FROM users") != 0 {
		t.Fatal("account exists before confirmation")
	}
	session, e := s.ConfirmSignup(ctx, token, testPassword)
	if e != nil {
		t.Fatal(e)
	}
	u, e := s.Session(ctx, session)
	if e != nil || u.Email != "new@example.test" {
		t.Fatal(u, e)
	}
	if _, e = s.ConfirmSignup(ctx, token, testPassword); !errors.Is(e, ErrInvalidToken) {
		t.Fatal("replayed link accepted", e)
	}
	has, e := s.HasAccount(ctx, "NEW@example.test")
	if e != nil || !has {
		t.Fatal("account not found", e)
	}
}

func TestConfirmSignupRejects(t *testing.T) {
	pool := testDatabase(t)
	s := NewStore(pool)
	ctx := context.Background()
	expired := startSignup(t, s, "expired@example.test")
	if _, e := pool.Exec(ctx, "UPDATE pending_signups SET expires_at=now()-interval '1 second'"); e != nil {
		t.Fatal(e)
	}
	replaced := startSignup(t, s, "replaced@example.test")
	startSignup(t, s, "replaced@example.test")
	for name, token := range map[string]string{"expired": expired, "replaced": replaced, "malformed": "garbage"} {
		if _, e := s.ConfirmSignup(ctx, token, testPassword); !errors.Is(e, ErrInvalidToken) {
			t.Errorf("%s link: %v", name, e)
		}
	}
	if count(t, pool, "SELECT count(*) FROM users") != 0 {
		t.Fatal("rejected link created an account")
	}
}

func TestConfirmSignupOnce(t *testing.T) {
	pool := testDatabase(t)
	s := NewStore(pool)
	token := startSignup(t, s, "race@example.test")
	var wg sync.WaitGroup
	results := make([]error, 2)
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, results[i] = s.ConfirmSignup(context.Background(), token, testPassword)
		}()
	}
	wg.Wait()
	ok, invalid := 0, 0
	for _, e := range results {
		if e == nil {
			ok++
		} else if errors.Is(e, ErrInvalidToken) {
			invalid++
		}
	}
	if ok != 1 || invalid != 1 || count(t, pool, "SELECT count(*) FROM users") != 1 {
		t.Fatal(results)
	}
}

func TestStartSignupSendFailureKeepsOldLink(t *testing.T) {
	pool := testDatabase(t)
	s := NewStore(pool)
	ctx := context.Background()
	token := startSignup(t, s, "retry@example.test")
	if s.StartSignup(ctx, "retry@example.test", func(string) error { return errors.New("smtp down") }) == nil {
		t.Fatal("delivery failure ignored")
	}
	if _, e := s.ConfirmSignup(ctx, token, testPassword); e != nil {
		t.Fatal("earlier link stopped working", e)
	}
}

func TestSignupFromInvite(t *testing.T) {
	pool := testDatabase(t)
	s := NewStore(pool)
	ctx := context.Background()
	var workspace string
	if e := pool.QueryRow(ctx, "INSERT INTO workspaces(name) VALUES('Acme') RETURNING id").Scan(&workspace); e != nil {
		t.Fatal(e)
	}
	invite := func(email, lifetime string) string {
		token, hash, _ := NewSessionToken()
		if _, e := pool.Exec(ctx, "INSERT INTO invitations(token_hash,workspace_id,email,role,expires_at) VALUES($1,$2,$3,'agent',now()+$4::interval)", hash[:], workspace, email, lifetime); e != nil {
			t.Fatal(e)
		}
		return token
	}
	valid := invite("agent@example.test", "1 hour")
	expired := invite("late@example.test", "-1 second")
	for name, token := range map[string]string{"expired": expired, "unknown": "garbage"} {
		if _, e := s.SignupFromInvite(ctx, token, testPassword); !errors.Is(e, ErrInvalidToken) {
			t.Errorf("%s invitation: %v", name, e)
		}
	}
	session, e := s.SignupFromInvite(ctx, valid, testPassword)
	if e != nil {
		t.Fatal(e)
	}
	u, e := s.Session(ctx, session)
	if e != nil || u.Email != "agent@example.test" {
		t.Fatal(u, e)
	}
	if count(t, pool, "SELECT count(*) FROM invitations WHERE email='agent@example.test'") != 1 {
		t.Fatal("invitation was consumed before acceptance")
	}
	if _, e = s.SignupFromInvite(ctx, valid, testPassword); !errors.Is(e, ErrAccountExists) {
		t.Fatal("second account", e)
	}
}
