package identity

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"
)

type Mailer struct {
	Addr, From, Mode, Username, Password string
	Local                                bool
	tlsConfig                            *tls.Config // Test trust roots only; no environment-controlled TLS bypass.
}

func MailerFromEnv(lookup func(string) string, local bool) (*Mailer, error) {
	m := &Mailer{Addr: lookup("SMTP_ADDR"), From: lookup("SMTP_FROM"), Mode: lookup("SMTP_MODE"), Username: lookup("SMTP_USERNAME"), Password: lookup("SMTP_PASSWORD"), Local: local}
	if m.Mode == "" {
		if local {
			m.Mode = "none"
		} else {
			m.Mode = "starttls"
		}
	}
	if m.From == "" && (local || m.Mode == "capture") {
		m.From = "support@example.test"
	}
	return m, m.validate()
}

func (m *Mailer) validate() error {
	if m.Addr == "" && m.Local {
		return nil
	}
	host, port, err := net.SplitHostPort(m.Addr)
	if err != nil || host == "" || port == "" || strings.ContainsAny(m.Addr, "\r\n\x00") {
		return fmt.Errorf("SMTP_ADDR must be host:port")
	}
	from, err := mail.ParseAddress(m.From)
	if err != nil || !strings.Contains(from.Address, "@") || strings.ContainsAny(m.From, "\r\n\x00") {
		return fmt.Errorf("SMTP_FROM must be a single valid sender address")
	}
	if (m.Username == "") != (m.Password == "") || len(m.Password) > 4096 || strings.ContainsAny(m.Username+m.Password, "\r\n\x00") {
		return fmt.Errorf("SMTP username/password must both be configured as bounded single-line values")
	}
	switch m.Mode {
	case "starttls", "tls":
	case "none":
		if !m.Local || m.Username != "" {
			return fmt.Errorf("Unencrypted SMTP is only available without authentication in local/test mode")
		}
	case "capture":
		if m.Addr != "mailpit:1025" || m.Username != "" {
			return fmt.Errorf("Capture mode only supports private mailpit:1025 without credentials")
		}
	default:
		return fmt.Errorf("SMTP_MODE must be starttls, tls, capture or local-only none")
	}
	return nil
}

func (m *Mailer) Send(ctx context.Context, to, subject, body string) error {
	if err := m.validate(); err != nil {
		return err
	}
	if m.Addr == "" {
		return fmt.Errorf("Email delivery is not configured")
	}
	recipient, err := mail.ParseAddress(to)
	if err != nil || recipient.Address != to || strings.ContainsAny(to+subject, "\r\n\x00") {
		return fmt.Errorf("Invalid email recipient or subject")
	}
	from, _ := mail.ParseAddress(m.From)
	host, _, _ := net.SplitHostPort(m.Addr)
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	conn, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp", m.Addr)
	if err != nil {
		return fmt.Errorf("SMTP connection failed")
	}
	defer conn.Close()
	deadline, _ := ctx.Deadline()
	if err = conn.SetDeadline(deadline); err != nil {
		return fmt.Errorf("SMTP deadline could not be set")
	}
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	tlsConfig := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	if m.tlsConfig != nil {
		tlsConfig = m.tlsConfig.Clone()
		tlsConfig.ServerName = host
		tlsConfig.MinVersion = tls.VersionTLS12
	}
	var transport net.Conn = conn
	if m.Mode == "tls" {
		secured := tls.Client(conn, tlsConfig)
		if err = secured.HandshakeContext(ctx); err != nil {
			return fmt.Errorf("SMTP TLS verification failed")
		}
		transport = secured
	}
	client, err := smtp.NewClient(transport, host)
	if err != nil {
		return fmt.Errorf("SMTP greeting failed")
	}
	defer client.Close()
	if m.Mode == "starttls" {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return fmt.Errorf("SMTP server does not offer required STARTTLS")
		}
		if err = client.StartTLS(tlsConfig); err != nil {
			return fmt.Errorf("SMTP TLS verification failed")
		}
	}
	if m.Username != "" {
		if state, ok := client.TLSConnectionState(); !ok || !state.HandshakeComplete {
			return fmt.Errorf("SMTP authentication requires verified TLS")
		}
		if err = client.Auth(smtp.PlainAuth("", m.Username, m.Password, host)); err != nil {
			return fmt.Errorf("SMTP authentication failed")
		}
	}
	if err = client.Mail(from.Address); err != nil {
		return fmt.Errorf("SMTP sender rejected")
	}
	if err = client.Rcpt(to); err != nil {
		return fmt.Errorf("SMTP recipient rejected")
	}
	var id [16]byte
	if _, err = rand.Read(id[:]); err != nil {
		return fmt.Errorf("Email preparation failed")
	}
	domain := from.Address[strings.LastIndex(from.Address, "@")+1:]
	header := "From: " + from.String() + "\r\nTo: " + to + "\r\nSubject: " + subject + "\r\nDate: " + time.Now().UTC().Format(time.RFC1123Z) + "\r\nMessage-ID: <" + hex.EncodeToString(id[:]) + "@" + domain + ">\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n"
	writer, err := client.Data()
	if err != nil {
		return fmt.Errorf("SMTP message was not accepted")
	}
	message := header + strings.ReplaceAll(strings.ReplaceAll(body, "\r\n", "\n"), "\n", "\r\n") + "\r\n"
	if _, err = io.WriteString(writer, message); err != nil {
		return fmt.Errorf("SMTP message transfer failed")
	}
	if err = writer.Close(); err != nil {
		return fmt.Errorf("SMTP message acceptance was not confirmed")
	}
	// DATA was acknowledged. A lost QUIT response must not turn acceptance into
	// a retry that could deliver duplicate recovery/invitation messages.
	_ = client.Quit()
	return nil
}

// Compatibility for local in-process fixtures. Live runtime always installs a
// validated Mailer and never takes this unencrypted path.
func SendMail(addr, to, subject, body string) error {
	return (&Mailer{Addr: addr, From: "support@example.test", Mode: "none", Local: true}).Send(context.Background(), to, subject, body)
}
func (h *HTTPHandler) sendMail(ctx context.Context, to, subject, body string) error {
	if h.Mailer != nil {
		return h.Mailer.Send(ctx, to, subject, body)
	}
	if !h.Local {
		return fmt.Errorf("Email delivery is not configured")
	}
	return SendMail(h.SMTP, to, subject, body)
}
