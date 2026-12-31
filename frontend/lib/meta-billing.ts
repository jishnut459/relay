const hub = "https://business.facebook.com/billing_hub/accounts/";

/**
 * Meta's billing page for one WhatsApp account. Meta documents only the list of
 * accounts, which is used when there is no real account. Alert emails build the
 * same address in backend/internal/support/payment_alert.go.
 */
export const metaBillingUrl = (waba = "") =>
  /^\d+$/.test(waba)
    ? `${hub}details/?account_type=whatsapp-business-account&asset_id=${waba}`
    : hub;
