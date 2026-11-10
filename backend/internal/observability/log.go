package observability

import (
	"log/slog"
	"net/url"
	"strings"
)

func NewLogger() *slog.Logger {
	return slog.New(slog.NewJSONHandler(nil, &slog.HandlerOptions{Level: slog.LevelInfo}))
}

func RedactDatabaseURL(value string) string {
	parsed, err := url.Parse(value)
	if err != nil || parsed.User == nil {
		return "[redacted]"
	}
	username := parsed.User.Username()
	if username == "" {
		return "[redacted]"
	}
	parsed.User = url.User(username)
	return strings.ReplaceAll(parsed.String(), "%3Cnil%3E", "")
}
