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

type User struct {
	SessionID string `json:"-"`
	ID        string `json:"id"`
	Email     string `json:"email"`
}

func (s *Store) Session(ctx context.Context, token string) (User, error) {
	hash := HashSessionToken(token)
	var u User
	err := s.pool.QueryRow(ctx, `SELECT u.id,u.email,s.id FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now()`, hash[:]).Scan(&u.ID, &u.Email, &u.SessionID)
	return u, err
}

func (s *Store) RequestReset(ctx context.Context, email string) (string, error) {
	token, hash, err := NewSessionToken()
	if err != nil {
		return "", err
	}
	tag, err := s.pool.Exec(ctx, `INSERT INTO password_resets(token_hash,user_id,expires_at) SELECT $1,id,now()+interval '30 minutes' FROM users WHERE email=$2`, hash[:], NormalizeEmail(email))
	if err != nil || tag.RowsAffected() == 0 {
		return "", err
	}
	return token, nil
}

func (s *Store) Reset(ctx context.Context, token, password string) error {
	passwordHash, err := HashPassword(password)
	if err != nil {
		return err
	}
	hash := HashSessionToken(token)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id string
	err = tx.QueryRow(ctx, `DELETE FROM password_resets WHERE token_hash=$1 AND expires_at>now() RETURNING user_id`, hash[:]).Scan(&id)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE users SET password_hash=$1 WHERE id=$2`, passwordHash, id); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM sessions WHERE user_id=$1`, id); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM password_resets WHERE user_id=$1`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
