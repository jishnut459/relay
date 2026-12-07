package identity

import (
	"errors"
	"testing"
)

func TestPasswordHashingAndVerification(t *testing.T) {
	hash, err := HashPassword("Qa7-correct-horse-battery-staple")
	if err != nil {
		t.Fatal(err)
	}
	if err := VerifyPassword(hash, "wrong-password-value"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("VerifyPassword() error = %v", err)
	}
	if err := VerifyPassword(hash, "Qa7-correct-horse-battery-staple"); err != nil {
		t.Fatal(err)
	}
}

func TestHashPasswordRejectsShortPassword(t *testing.T) {
	if _, err := HashPassword("short"); err == nil {
		t.Fatal("HashPassword() succeeded for a short password")
	}
}
