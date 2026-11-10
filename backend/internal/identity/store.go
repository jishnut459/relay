package identity

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	pool *pgxpool.Pool
}

func NewStore(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

func (s *Store) Register(ctx context.Context, email, password string) error {
	hash, err := HashPassword(password)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, "INSERT INTO users (email, password_hash) VALUES ($1, $2)", NormalizeEmail(email), hash)
	return err
}

func (s *Store) Login(ctx context.Context, email, password string) (string, error) {
	var userID, hash string
	err := s.pool.QueryRow(ctx, "SELECT id, password_hash FROM users WHERE email = $1", NormalizeEmail(email)).Scan(&userID, &hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrInvalidCredentials
	}
	if err != nil {
		return "", err
	}
	if err := VerifyPassword(hash, password); err != nil {
		return "", err
	}
	token, tokenHash, err := NewSessionToken()
	if err != nil {
		return "", err
	}
	_, err = s.pool.Exec(ctx, "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)", userID, tokenHash[:], time.Now().Add(30*24*time.Hour))
	return token, err
}

func (s *Store) Logout(ctx context.Context, token string) error {
	hash := HashSessionToken(token)
	_, err := s.pool.Exec(ctx, "DELETE FROM sessions WHERE token_hash = $1", hash[:])
	return err
}
