package config

import (
	"errors"
	"fmt"
	"net/url"
)

var ErrInvalidDatabaseURL = errors.New("DATABASE_URL must be a valid postgres URL")

type Config struct {
	APIAddr     string
	DatabaseURL string
}

func Load(lookup func(string) string) (Config, error) {
	cfg := Config{APIAddr: lookup("API_ADDR"), DatabaseURL: lookup("DATABASE_URL")}
	if cfg.APIAddr == "" {
		cfg.APIAddr = ":8080"
	}
	if cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("%w: value is required", ErrInvalidDatabaseURL)
	}
	parsed, err := url.Parse(cfg.DatabaseURL)
	if err != nil || (parsed.Scheme != "postgres" && parsed.Scheme != "postgresql") || parsed.Host == "" {
		return Config{}, ErrInvalidDatabaseURL
	}
	return cfg, nil
}
