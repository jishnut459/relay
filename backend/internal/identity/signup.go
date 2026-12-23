package identity

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	ErrInvalidToken  = errors.New("invalid or expired link")
	ErrAccountExists = errors.New("account already exists")
)

func (s *Store) HasAccount(ctx context.Context, email string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE email=$1)", NormalizeEmail(email)).Scan(&exists)
	return exists, err
}

// StartSignup replaces any earlier link for the address. The replacement is kept
// only if send succeeds, so a failed delivery leaves the earlier link working.
func (s *Store) StartSignup(ctx context.Context, email string, send func(token string) error) error {
	token, hash, err := NewSessionToken()
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `INSERT INTO pending_signups(email,token_hash,expires_at) VALUES($1,$2,now()+interval '24 hours')
		ON CONFLICT (email) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,created_at=now()`, NormalizeEmail(email), hash[:]); err != nil {
		return err
	}
	if err = send(token); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ConfirmSignup consumes a verification link and creates the signed-in account.
func (s *Store) ConfirmSignup(ctx context.Context, token, password string) (string, error) {
	hash := HashSessionToken(token)
	return s.createAccount(ctx, password, ErrInvalidToken, `DELETE FROM pending_signups WHERE token_hash=$1 AND expires_at>now() RETURNING email`, hash[:])
}

// SignupFromInvite creates the account for an invitation's own address. The
// invitation stays until the signed-in user accepts it.
func (s *Store) SignupFromInvite(ctx context.Context, inviteToken, password string) (string, error) {
	hash := HashSessionToken(inviteToken)
	return s.createAccount(ctx, password, ErrAccountExists, `SELECT email FROM invitations WHERE token_hash=$1 AND expires_at>now() FOR UPDATE`, hash[:])
}

func (s *Store) createAccount(ctx context.Context, password string, taken error, emailQuery string, tokenHash []byte) (string, error) {
	passwordHash, err := HashPassword(password)
	if err != nil {
		return "", err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var email, userID string
	err = tx.QueryRow(ctx, emailQuery, tokenHash).Scan(&email)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrInvalidToken
	}
	if err != nil {
		return "", err
	}
	email = NormalizeEmail(email)
	err = tx.QueryRow(ctx, "INSERT INTO users(email,password_hash) VALUES($1,$2) ON CONFLICT (email) DO NOTHING RETURNING id", email, passwordHash).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", taken
	}
	if err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, "DELETE FROM pending_signups WHERE email=$1", email); err != nil {
		return "", err
	}
	session, sessionHash, err := NewSessionToken()
	if err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)", userID, sessionHash[:], time.Now().Add(30*24*time.Hour)); err != nil {
		return "", err
	}
	return session, tx.Commit(ctx)
}
