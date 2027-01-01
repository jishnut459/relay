package support

import (
	"fmt"
	"regexp"
	"strconv"
)

// Reasons for the codes Meta gives when it refuses or cannot deliver a message:
// https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes/
// Each one is in full sentences and ends with what to do, so the chat adds no
// advice of its own. "Choose a template" also shows the button that opens them.
var failureReasons = map[int]string{
	paymentProblem: paymentFailure,

	130403: "This customer blocked your business on WhatsApp. Contact them another way.",
	131021: "This is your own WhatsApp number. Send to a different number.",
	131026: "WhatsApp could not deliver this. The number may not be on WhatsApp, or the customer's app may be out of date. Contact them another way.",
	131030: "Your test number can only message numbers on its allowed list at Meta. Ask a workspace admin to add this one.",
	131050: "This customer stopped marketing messages from your business. Do not send them again.",

	130472: "Meta held back this marketing message as part of an experiment. Sending it again will not help.",
	131049: "Meta held back this marketing message to limit how many the customer gets. Wait at least 24 hours before you send it again.",

	131047: "More than 24 hours have passed since the customer last wrote. Choose a template to send instead.",
	132000: "The template values do not match the template. Choose a template and fill in every value.",
	132001: "This template is not approved, or not in this language. Choose a template that is approved.",
	132007: "This template breaks a WhatsApp policy. Choose a template that is approved.",
	132012: "A template value has the wrong format. Choose a template and check its values.",
	132015: "Meta paused this template because of low quality. Choose a template that is active.",
	132016: "Meta disabled this template because of low quality. Choose a template that is active.",

	130429: "Your WhatsApp number sent too many messages at once. Wait a few minutes, then send it again.",
	80007:  "Your WhatsApp account sent too many messages at once. Wait a few minutes, then send it again.",
	131056: "Too many messages went to this customer in a short time. Wait a few minutes, then send it again.",
	131000: "Something went wrong at Meta. Send it again.",
	131016: "WhatsApp is temporarily unavailable. Wait a few minutes, then send it again.",
	131057: "Meta is updating your WhatsApp account. Wait a few minutes, then send it again.",

	131051: "WhatsApp does not support this type of message. Send it in another form.",
	131053: "WhatsApp could not accept this file. Try another file or format.",

	368:    "Meta restricted your WhatsApp account. Ask a workspace admin to check it in WhatsApp Manager.",
	130497: "Your WhatsApp account cannot message customers in this country. Ask a workspace admin to check it in WhatsApp Manager.",
	131005: "Relay does not have permission to send from this WhatsApp account. Ask a workspace admin to reconnect WhatsApp.",
	131031: "Meta restricted your WhatsApp account. Ask a workspace admin to check it in WhatsApp Manager.",
	131037: "Meta has not approved the display name of your WhatsApp number. Ask a workspace admin to check it in WhatsApp Manager.",
	131045: "Your WhatsApp number is not registered with Meta. Ask a workspace admin to reconnect WhatsApp.",
	131048: "Meta limited your WhatsApp number because customers blocked or reported its messages. Ask a workspace admin to check it in WhatsApp Manager.",
	133010: "Your WhatsApp number is not registered with Meta. Ask a workspace admin to reconnect WhatsApp.",
}

// failureReason explains a code. For one it does not know, it keeps the general
// text and adds the number, so that the cause can still be looked up.
func failureReason(code int, general string) string {
	if reason, known := failureReasons[code]; known {
		return reason
	}
	if code == 0 {
		return general
	}
	return fmt.Sprintf("%s (code %d)", general, code)
}

var simulatedFailure = regexp.MustCompile(`\[fail(?::(\d{1,6}))?\]`)

// simulateFailure reads [fail] or [fail:131026] in a local message.
func simulateFailure(body string) (providerError, bool) {
	match := simulatedFailure.FindStringSubmatch(body)
	if match == nil {
		return providerError{}, false
	}
	code, _ := strconv.Atoi(match[1])
	return providerError{status: 400, code: code}, true
}
