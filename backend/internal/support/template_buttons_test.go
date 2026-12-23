package support

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func quickReply(text string) templateButton {
	return templateButton{Type: "QUICK_REPLY", Text: text}
}

func link(url, example string) templateButton {
	return templateButton{Type: "URL", Text: "Track", URL: url, Example: example}
}

func phoneButton(number string) templateButton {
	return templateButton{Type: "PHONE_NUMBER", Text: "Call us", Phone: number}
}

func coupon(example string) templateButton {
	return templateButton{Type: "COPY_CODE", Example: example}
}

func baseDraft() templateDraft {
	return templateDraft{Name: "order_update", Language: "en_US", Format: named,
		Body: "Hello {{customer_name}}, ready.", Examples: map[string]string{"customer_name": "Sam"}}
}

func fullDraft() templateDraft {
	d := baseDraft()
	d.Category, d.Header, d.Footer = "MARKETING", "News for {{city}}", "Reply STOP to opt out"
	d.Examples["header:city"] = "Pune"
	d.Buttons = []templateButton{quickReply("Yes"), quickReply("No"), link("https://shop.example.test/o/{{1}}", "ORD-1"), phoneButton("+919800000000"), coupon("SAVE20")}
	return d
}

func TestTemplateDraftValidation(t *testing.T) {
	repeat := func(n int, b func(int) templateButton) []templateButton {
		out := []templateButton{}
		for i := range n {
			out = append(out, b(i))
		}
		return out
	}
	marketing := func(buttons ...templateButton) func(*templateDraft) {
		return func(d *templateDraft) { d.Category, d.Buttons = "MARKETING", buttons }
	}
	for _, tc := range []struct {
		name  string
		valid bool
		edit  func(*templateDraft)
	}{
		{"base", true, func(*templateDraft) {}},
		{"lower-case category", true, func(d *templateDraft) { d.Category = "marketing" }},
		{"all parts", true, func(d *templateDraft) { *d = fullDraft() }},
		{"authentication", false, func(d *templateDraft) { d.Category = "AUTHENTICATION" }},
		{"long header", false, func(d *templateDraft) { d.Header = strings.Repeat("é", 61) }},
		{"header on two lines", false, func(d *templateDraft) { d.Header = "a\nb" }},
		{"two header variables", false, func(d *templateDraft) {
			d.Header = "{{a}} and {{b}}"
			d.Examples["header:a"], d.Examples["header:b"] = "1", "2"
		}},
		{"header sample missing", false, func(d *templateDraft) { d.Header = "For {{city}}" }},
		{"11 quick replies", false, marketing(repeat(11, func(i int) templateButton { return quickReply(fmt.Sprint(i)) })...)},
		{"11 buttons in total", false, marketing(append(repeat(10, func(i int) templateButton { return quickReply(fmt.Sprint(i)) }), coupon("A"))...)},
		{"3 links", false, marketing(repeat(3, func(i int) templateButton {
			b := link("https://example.test", "")
			b.Text = fmt.Sprint(i)
			return b
		})...)},
		{"2 phones", false, marketing(phoneButton("+919800000000"), phoneButton("+919800000001"))},
		{"2 copy codes", false, marketing(coupon("A"), coupon("B"))},
		{"copy code on utility", false, func(d *templateDraft) { d.Buttons = []templateButton{coupon("A")} }},
		{"long label", false, marketing(quickReply(strings.Repeat("a", 41)))},
		{"empty label", false, marketing(quickReply(" "))},
		{"duplicate quick reply", false, marketing(quickReply("Yes"), quickReply("Yes"))},
		{"http link", false, marketing(link("http://example.test", ""))},
		{"variable not at end", false, marketing(link("https://example.test/{{1}}/x", "a"))},
		{"named link variable", false, marketing(link("https://example.test/{{code}}", "a"))},
		{"link sample missing", false, marketing(link("https://example.test/{{1}}", ""))},
		{"long link", false, marketing(link("https://example.test/"+strings.Repeat("a", 2000), ""))},
		{"bad phone", false, marketing(phoneButton("abc"))},
		{"split quick replies", false, marketing(quickReply("A"), link("https://example.test", ""), quickReply("B"))},
		{"long coupon", false, marketing(coupon(strings.Repeat("a", 21)))},
		{"unknown button", false, marketing(templateButton{Type: "FLOW", Text: "Go"})},
	} {
		d := baseDraft()
		tc.edit(&d)
		if !d.normalize() {
			t.Fatalf("%s: rejected as oversized", tc.name)
		}
		if got := d.validate(); (got == "") != tc.valid {
			t.Errorf("%s: valid=%v, got %q", tc.name, tc.valid, got)
		}
	}
	d := baseDraft()
	if !d.normalize() || d.Category != "UTILITY" || d.Buttons == nil {
		t.Fatal("defaults", d.Category, d.Buttons)
	}
}

func TestTemplateDraftComponents(t *testing.T) {
	d := fullDraft()
	d.normalize()
	data, _ := json.Marshal(d.components())
	var out []map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	var types []string
	for _, c := range out {
		types = append(types, c["type"].(string))
	}
	if strings.Join(types, ",") != "HEADER,BODY,FOOTER,BUTTONS" {
		t.Fatal(types)
	}
	for _, want := range []string{
		`"format":"TEXT"`,
		`"header_text_named_params":[{"param_name":"city","example":"Pune"}]`,
		`{"type":"URL","text":"Track","url":"https://shop.example.test/o/{{1}}","example":["ORD-1"]}`,
		`{"type":"COPY_CODE","example":"SAVE20"}`,
		`{"type":"PHONE_NUMBER","text":"Call us","phone_number":"+919800000000"}`,
		`{"type":"BUTTONS","buttons":[`,
	} {
		if !strings.Contains(string(data), want) {
			t.Errorf("missing %s in %s", want, data)
		}
	}
}
