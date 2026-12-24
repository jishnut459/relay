package support

import "testing"

func TestTemplatePhoneIsStoredWithoutSeparators(t *testing.T) {
	d := templateDraft{Buttons: []templateButton{{Type: "PHONE_NUMBER", Text: "Call", Phone: " +91 (980) 000-1234 "}}}
	if !d.normalize() || d.Buttons[0].Phone != "+919800001234" {
		t.Fatal(d.Buttons)
	}
}
