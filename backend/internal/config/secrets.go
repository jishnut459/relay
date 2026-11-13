package config

import (
	"fmt"
	"io"
	"os"
	"strings"
)

// LoadSecrets supports the Docker secret-file convention for both entrypoints.
// Conflicting sources fail closed; errors never contain file contents or paths.
func LoadSecrets() error {
	for _, name := range []string{"DATABASE_URL", "CREDENTIAL_KEY", "META_APP_SECRET", "META_VERIFY_TOKEN", "SMTP_PASSWORD"} {
		path := os.Getenv(name + "_FILE")
		if path == "" {
			continue
		}
		if os.Getenv(name) != "" {
			return fmt.Errorf("configure only one of %s and %s_FILE", name, name)
		}
		value, err := readSecret(path)
		if err != nil {
			return fmt.Errorf("cannot read %s_FILE", name)
		}
		if err := os.Setenv(name, value); err != nil {
			return fmt.Errorf("cannot load %s_FILE", name)
		}
	}
	return nil
}

func readSecret(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 16384 {
		return "", fmt.Errorf("invalid secret file")
	}
	b, err := io.ReadAll(io.LimitReader(f, 16385))
	if err != nil || len(b) > 16384 {
		return "", fmt.Errorf("invalid secret file")
	}
	// Accommodate files written by a text editor without changing other bytes.
	value := strings.TrimSuffix(strings.TrimSuffix(string(b), "\n"), "\r")
	if strings.ContainsAny(value, "\x00\r\n") {
		return "", fmt.Errorf("secret must be a single line")
	}
	return value, nil
}
