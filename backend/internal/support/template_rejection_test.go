package support

import "testing"

func TestLibraryEntryDropsNoRejectionSentinel(t *testing.T) {
	for _, status := range []string{"APPROVED", "PENDING"} {
		m := metaTemplate{Name: "a", Language: "en_US", Status: status, Rejection: "NONE"}
		if got := m.libraryEntry(templateAccount{}).Rejection; got != "" {
			t.Errorf("%s: rejection = %q, want empty", status, got)
		}
	}
	m := metaTemplate{Name: "a", Language: "en_US", Status: "REJECTED", Rejection: "INCORRECT_CATEGORY"}
	if got := m.libraryEntry(templateAccount{}).Rejection; got != "INCORRECT_CATEGORY" {
		t.Errorf("rejection = %q, want the real reason", got)
	}
}
