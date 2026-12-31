package identity

import (
	"fmt"
	"html/template"
	"strings"
)

type Email struct {
	Subject string
	Text    string
	HTML    string
}

type emailContent struct {
	Title, Action, URL string
	Before, After      []string
}

func InvitationEmail(origin, token, name, workspace, address string) (Email, error) {
	return renderEmail(emailContent{
		Title:  "You’re invited to join a workspace on Relay",
		Action: "Accept invitation",
		URL:    origin + "/?invite=" + token,
		Before: []string{
			"Hello " + name + ",",
			"You’ve been invited to join " + workspace + " on Relay.",
			"Create an account or sign in with " + address + ", then accept the invitation. You do not need to create a workspace or connect a WhatsApp number.",
		},
		After: []string{"This invitation link expires after 48 hours and can be used once."},
	})
}

func passwordResetEmail(origin, token string) (Email, error) {
	return renderEmail(emailContent{
		Title:  "Reset your Relay password",
		Action: "Reset password",
		URL:    origin + "/?reset=" + token,
		Before: []string{"We received a request to reset your Relay password."},
		After: []string{
			"This password reset link expires after 30 minutes and can be used once.",
			"If you didn’t request a password reset, you can ignore this email.",
		},
	})
}

func verificationEmail(origin, token string) (Email, error) {
	return renderEmail(emailContent{
		Title:  "Verify your email",
		Action: "Verify email",
		URL:    origin + "/?verify=" + token,
		Before: []string{"Verify this address to finish creating your Relay account. You will set your password next."},
		After: []string{
			"This link expires after 24 hours and can be used once.",
			"If you didn’t request this, you can ignore this email.",
		},
	})
}

func existingAccountEmail(origin string) (Email, error) {
	return renderEmail(emailContent{
		Title:  "You already have a Relay account",
		Action: "Reset password",
		URL:    origin + "/?forgot=1",
		Before: []string{"Someone, probably you, tried to sign up with this address. It already has an account, so you can sign in."},
		After:  []string{"If you forgot your password, use the button above. If this wasn’t you, you can ignore this email."},
	})
}

// PaymentBlockedEmail tells an owner or admin that Meta refuses messages. The
// link goes to Meta, because Relay takes no payments for messages.
func PaymentBlockedEmail(workspace, billing string) (Email, error) {
	return renderEmail(emailContent{
		Title:  "Meta is blocking messages for " + workspace,
		Action: "Fix in Meta",
		URL:    billing,
		Before: []string{
			"There is a payment problem, usually no balance or no payment method. Templates are not reaching customers.",
			"Add funds or fix the payment method in Meta to start sending again.",
		},
		After: []string{
			"You pay Meta directly. Relay never asks for payment details.",
			"You get this because you are an owner or admin of " + workspace + ".",
		},
	})
}

func renderEmail(content emailContent) (Email, error) {
	var html strings.Builder
	if err := relayEmailLayout.Execute(&html, content); err != nil {
		return Email{}, fmt.Errorf("Email preparation failed")
	}
	text := []string{"Relay", content.Title}
	text = append(text, content.Before...)
	text = append(text, content.Action+":\n"+content.URL)
	text = append(text, content.After...)
	return Email{Subject: content.Title, Text: strings.Join(text, "\n\n"), HTML: html.String()}, nil
}

var relayEmailLayout = template.Must(template.New("relay-email").Parse(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{{.Title}}</title>
</head>
<body style="margin:0;background:#fafafa;color:#171717;font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fafafa;">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e5e5e5;border-radius:12px;">
        <tr><td style="padding:24px;text-align:left;font-size:16px;line-height:1.55;">
          <p style="margin:0 0 24px;color:#171717;font-size:22px;font-weight:700;">Relay</p>
          <h1 style="margin:0 0 16px;font-size:26px;line-height:1.25;">{{.Title}}</h1>
          {{range .Before}}<p style="margin:0 0 16px;overflow-wrap:anywhere;">{{.}}</p>{{end}}
          <p style="margin:24px 0;"><a href="{{.URL}}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#171717;color:#fff;font-weight:700;text-decoration:none;">{{.Action}}</a></p>
          <p style="margin:0 0 20px;font-size:14px;overflow-wrap:anywhere;word-break:break-word;">If the button doesn’t work, copy and paste this link into your browser:<br>
            <a href="{{.URL}}" style="color:#171717;">{{.URL}}</a>
          </p>
          {{range .After}}<p style="margin:0 0 12px;">{{.}}</p>{{end}}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`))
