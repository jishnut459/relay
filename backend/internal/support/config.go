package support

import (
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"os"
	"strings"
	_ "time/tzdata"
)

func FromEnv(pool *pgxpool.Pool, auth *identity.HTTPHandler) (*Server, error) {
	local := os.Getenv("APP_ENV") == "local" || os.Getenv("APP_ENV") == "test"
	origin := os.Getenv("APP_ORIGIN")
	if origin == "" && local {
		origin = "http://localhost:3000"
	}
	if !local && !strings.HasPrefix(origin, "https://") {
		return nil, fmt.Errorf("APP_ORIGIN must be HTTPS outside local/test mode")
	}
	key, e := Key(os.Getenv("CREDENTIAL_KEY"), local)
	if e != nil {
		return nil, e
	}
	var mailer *identity.Mailer
	if auth != nil {
		mailer, e = identity.MailerFromEnv(os.Getenv, local)
		if e != nil {
			return nil, e
		}
		auth.Mailer = mailer
	}
	return &Server{Pool: pool, Auth: auth, Local: local, Origin: origin, SMTP: os.Getenv("SMTP_ADDR"), Mailer: mailer, Key: key, AppSecret: os.Getenv("META_APP_SECRET"), VerifyToken: os.Getenv("META_VERIFY_TOKEN"), GraphVersion: os.Getenv("META_GRAPH_VERSION"),
		MetaAppID: os.Getenv("META_APP_ID"), MetaSignupConfigID: os.Getenv("META_EMBEDDED_SIGNUP_CONFIG_ID"), Proofreader: NewProofreader(os.Getenv("PROOFREAD_URL"))}, nil
}
