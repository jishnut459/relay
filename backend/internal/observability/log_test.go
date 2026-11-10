package observability

import (
	"strings"
	"testing"
)

func TestRedactDatabaseURLRemovesPassword(t *testing.T) {
	got := RedactDatabaseURL("postgres://app:top-secret@db:5432/whatsapp")
	if strings.Contains(got, "top-secret") {
		t.Fatalf("redacted URL contains password: %q", got)
	}
	if !strings.Contains(got, "app@db") {
		t.Fatalf("redacted URL lost non-secret address details: %q", got)
	}
}
