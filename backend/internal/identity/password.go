package identity

import (
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

var ErrInvalidCredentials = errors.New("invalid credentials")

func NormalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func newPasswordError(password string) string {
	if utf8.RuneCountInString(password) < 8 {
		return "Use at least 8 characters"
	}
	if len(password) > 72 {
		return "Your password is too long. Use a shorter password, especially if it contains emoji or accented letters"
	}
	var upper, lower, number bool
	var previous rune
	consecutive := 0
	for _, character := range password {
		upper = upper || unicode.IsUpper(character)
		lower = lower || unicode.IsLower(character)
		number = number || unicode.IsDigit(character)
		if character != previous {
			previous = character
			consecutive = 0
		}
		consecutive++
		if consecutive == 3 {
			return "Avoid using the same character three times in a row"
		}
	}
	if !upper || !lower || !number {
		return "Use at least one uppercase letter, one lowercase letter, and one number"
	}
	return ""
}

func HashPassword(password string) (string, error) {
	if detail := newPasswordError(password); detail != "" {
		return "", errors.New(detail)
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	return string(hash), err
}

func VerifyPassword(hash, password string) error {
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) != nil {
		return ErrInvalidCredentials
	}
	return nil
}
