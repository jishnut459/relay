package identity

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func mailFixture(t *testing.T, mode string) (string, *tls.Config, chan string, *atomic.Int32) {
	t.Helper()
	certificate := httptest.NewTLSServer(http.NotFoundHandler())
	serverTLS := certificate.TLS.Clone()
	roots := x509.NewCertPool()
	roots.AddCert(certificate.Certificate())
	certificate.Close()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	out := make(chan string, 4)
	auths := &atomic.Int32{}
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
				secured := false
				if mode == "tls" {
					conn = tls.Server(conn, serverTLS)
					if conn.(*tls.Conn).Handshake() != nil {
						return
					}
					secured = true
				}
				fmt.Fprint(conn, "220 fixture ESMTP\r\n")
				reader := bufio.NewReader(conn)
				for {
					line, err := reader.ReadString('\n')
					if err != nil {
						return
					}
					switch {
					case strings.HasPrefix(line, "EHLO"), strings.HasPrefix(line, "HELO"):
						if strings.HasPrefix(mode, "starttls") && !secured {
							fmt.Fprint(conn, "250-fixture\r\n250 STARTTLS\r\n")
						} else {
							fmt.Fprint(conn, "250-fixture\r\n250 AUTH PLAIN\r\n")
						}
					case strings.HasPrefix(line, "STARTTLS"):
						fmt.Fprint(conn, "220 begin TLS\r\n")
						conn = tls.Server(conn, serverTLS)
						if conn.(*tls.Conn).Handshake() != nil {
							return
						}
						secured = true
						reader = bufio.NewReader(conn)
					case strings.HasPrefix(line, "AUTH PLAIN "):
						auths.Add(1)
						decoded, err := base64.StdEncoding.DecodeString(strings.TrimSpace(strings.TrimPrefix(line, "AUTH PLAIN ")))
						if !secured || err != nil || string(decoded) != "\x00smtp-user\x00private-password" {
							fmt.Fprint(conn, "535 private-password should never leak\r\n")
							return
						}
						fmt.Fprint(conn, "235 authenticated\r\n")
					case strings.HasPrefix(line, "MAIL FROM:"), strings.HasPrefix(line, "RCPT TO:"):
						fmt.Fprint(conn, "250 accepted\r\n")
					case strings.HasPrefix(line, "DATA"):
						fmt.Fprint(conn, "354 message\r\n")
						var body strings.Builder
						for {
							part, err := reader.ReadString('\n')
							if err != nil {
								return
							}
							if part == ".\r\n" {
								break
							}
							body.WriteString(part)
						}
						out <- body.String()
						if mode == "starttls_reject_data" {
							fmt.Fprint(conn, "554 private-provider-detail\r\n")
							return
						}
						fmt.Fprint(conn, "250 queued\r\n")
					case strings.HasPrefix(line, "QUIT"):
						if mode == "starttls_lost_quit" {
							return
						}
						fmt.Fprint(conn, "221 bye\r\n")
						return
					default:
						fmt.Fprint(conn, "500 invalid command\r\n")
					}
				}
			}()
		}
	}()
	return listener.Addr().String(), &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}, out, auths
}

func TestMailerVerifiedTLSAndAuthentication(t *testing.T) {
	for _, mode := range []string{"starttls", "tls"} {
		t.Run(mode, func(t *testing.T) {
			addr, trust, out, auths := mailFixture(t, mode)
			mailer := &Mailer{Addr: addr, From: "Support Team <help@example.test>", Mode: mode, Username: "smtp-user", Password: "private-password", tlsConfig: trust}
			if err := mailer.Send(context.Background(), "agent@example.test", "Join your support team", "Hello\nhttps://support.example.test/?invite=fixture"); err != nil {
				t.Fatal(err)
			}
			if auths.Load() != 1 {
				t.Fatal("missing TLS-protected authentication")
			}
			select {
			case message := <-out:
				for _, header := range []string{"From: \"Support Team\" <help@example.test>", "To: agent@example.test", "Content-Type: text/plain; charset=UTF-8", "Message-ID:", "https://support.example.test/?invite=fixture"} {
					if !strings.Contains(message, header) {
						t.Fatal("missing expected MIME/header", header, message)
					}
				}
				if strings.Contains(message, "private-password") {
					t.Fatal("credential included in email")
				}
			case <-time.After(time.Second):
				t.Fatal("message not received")
			}
		})
	}
}

func TestMailerNeverDowngradesOrLeaksCredentials(t *testing.T) {
	for _, scenario := range []string{"no_starttls", "untrusted", "auth_rejected"} {
		t.Run(scenario, func(t *testing.T) {
			serverMode := "starttls"
			if scenario == "no_starttls" {
				serverMode = "plain"
			}
			addr, trust, _, auths := mailFixture(t, serverMode)
			mailer := &Mailer{Addr: addr, From: "help@example.test", Mode: "starttls", Username: "smtp-user", Password: "private-password", tlsConfig: trust}
			if scenario == "untrusted" {
				mailer.tlsConfig = nil
			}
			if scenario == "auth_rejected" {
				mailer.Password = "incorrect-private-password"
			}
			err := mailer.Send(context.Background(), "agent@example.test", "Reset", "link")
			if err == nil || strings.Contains(err.Error(), "private-password") {
				t.Fatal("insecure delivery or leaked credentials", err)
			}
			if scenario != "auth_rejected" && auths.Load() != 0 {
				t.Fatal("credentials transmitted before verified TLS")
			}
		})
	}
}

func TestMailerConfigurationAndHeaderValidation(t *testing.T) {
	for _, values := range []map[string]string{
		{"SMTP_ADDR": "relay.example.test:587", "SMTP_MODE": "none", "SMTP_FROM": "help@example.test"},
		{"SMTP_ADDR": "relay.example.test:587", "SMTP_MODE": "capture", "SMTP_FROM": "help@example.test"},
		{"SMTP_ADDR": "relay.example.test:587", "SMTP_MODE": "starttls", "SMTP_FROM": "help@example.test", "SMTP_USERNAME": "user"},
		{"SMTP_ADDR": "relay.example.test:587", "SMTP_MODE": "tls", "SMTP_FROM": "help@example.test\r\nBcc: other@example.test"},
	} {
		if _, err := MailerFromEnv(func(k string) string { return values[k] }, false); err == nil {
			t.Fatal("invalid mail configuration accepted")
		}
	}
	if _, err := MailerFromEnv(func(k string) string {
		if k == "SMTP_ADDR" {
			return "mailpit:1025"
		}
		if k == "SMTP_MODE" {
			return "capture"
		}
		return ""
	}, false); err != nil {
		t.Fatal(err)
	}
	mailer := &Mailer{Addr: "127.0.0.1:1", Mode: "none", Local: true, From: "help@example.test"}
	for _, bad := range []struct{ to, subject string }{{"agent@example.test\r\nBcc: other@example.test", "Reset"}, {"agent@example.test", "Reset\r\nBcc: other@example.test"}} {
		if err := mailer.Send(context.Background(), bad.to, bad.subject, "body"); err == nil || err.Error() != "Invalid email recipient or subject" {
			t.Fatal(err)
		}
	}
}

func TestMailerAcceptanceRequiresDATAAckButNotQUIT(t *testing.T) {
	for _, mode := range []string{"starttls_reject_data", "starttls_lost_quit"} {
		t.Run(mode, func(t *testing.T) {
			addr, trust, _, _ := mailFixture(t, mode)
			mailer := &Mailer{Addr: addr, From: "help@example.test", Mode: "starttls", Username: "smtp-user", Password: "private-password", tlsConfig: trust}
			err := mailer.Send(context.Background(), "agent@example.test", "Reset", "link")
			if mode == "starttls_lost_quit" && err != nil {
				t.Fatal("accepted DATA must not become a duplicate-send retry", err)
			}
			if mode == "starttls_reject_data" && (err == nil || err.Error() != "SMTP message acceptance was not confirmed") {
				t.Fatal("DATA rejection must fail with a sanitized error", err)
			}
		})
	}
}

func TestMailerCancellationBoundsGreetingWait(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	go func() {
		conn, err := listener.Accept()
		if err == nil {
			defer conn.Close()
			var b [1]byte
			_, _ = conn.Read(b[:])
		}
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	start := time.Now()
	err = (&Mailer{Addr: listener.Addr().String(), Mode: "none", Local: true, From: "help@example.test"}).Send(ctx, "agent@example.test", "Reset", "link")
	if err == nil || time.Since(start) > 2*time.Second {
		t.Fatal("SMTP operation ignored cancellation", err)
	}
}
