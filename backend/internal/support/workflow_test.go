package support

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"testing"
	"time"
)

func TestWorkflow(t *testing.T) {
	g := starter(false)
	if e := Validate(g); e != nil {
		t.Fatal(e)
	}
	out := Execute(g, "", "hello", time.Now(), "UTC")
	if out.Node != "menu" || out.Done || len(out.Messages) != 1 {
		t.Fatal(out)
	}
	out = Execute(g, out.Node, "Talk to a person", time.Now(), "UTC")
	if !out.Handover || !out.Done {
		t.Fatal(out)
	}
	g.Nodes[2].Next = "menu"
	if Validate(g) == nil {
		t.Fatal("cycle accepted")
	}
	g = starter(false)
	g.Nodes = append(g.Nodes, Node{ID: "orphan", Type: "handover"})
	if Validate(g) == nil {
		t.Fatal("unreachable node accepted")
	}
	g = starter(false)
	g.Nodes[0].Next = "missing"
	if Validate(g) == nil {
		t.Fatal("missing reference accepted")
	}
}
func TestBusinessHours(t *testing.T) {
	g := starter(true)
	if e := Validate(g); e != nil {
		t.Fatal(e)
	}
	open := Execute(g, "", "", time.Date(2026, 11, 12, 10, 0, 0, 0, time.UTC), "UTC")
	closed := Execute(g, "", "", time.Date(2026, 11, 14, 10, 0, 0, 0, time.UTC), "UTC")
	if !open.Handover || closed.Handover {
		t.Fatal(open, closed)
	}
}
func TestWebhookSignature(t *testing.T) {
	b := []byte(`{"object":"whatsapp_business_account"}`)
	mac := hmac.New(sha256.New, []byte("secret"))
	mac.Write(b)
	sig := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	if !validSignature("secret", b, sig) || validSignature("secret", append(b, ' '), sig) || validSignature("", b, sig) {
		t.Fatal("signature validation")
	}
}
func TestCredentialEncryption(t *testing.T) {
	key, e := Key("", true)
	if e != nil {
		t.Fatal(e)
	}
	s := Server{Key: key}
	b, e := s.seal([]byte("token"))
	if e != nil {
		t.Fatal(e)
	}
	v, e := s.unseal(b)
	if e != nil || string(v) != "token" {
		t.Fatal(e)
	}
	b[len(b)-1] ^= 1
	if _, e = s.unseal(b); e == nil {
		t.Fatal("tamper accepted")
	}
	if _, e = Key("", false); e == nil {
		t.Fatal("live key optional")
	}
}
