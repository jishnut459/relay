package observability

import (
	"log/slog"
	"net/url"
	"os"
)

func NewLogger() *slog.Logger {
	return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
}

func RedactDatabaseURL(value string) string {
	parsed, err := url.Parse(value)
	if err != nil || parsed.User == nil || parsed.User.Username() == "" {
		return "[redacted]"
	}
	parsed.User = url.User(parsed.User.Username())
	return parsed.String()
}
