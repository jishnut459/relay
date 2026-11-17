export function replyWindow(
  lastInbound: string | null | undefined,
  now: number,
) {
  const timestamp = lastInbound ? Date.parse(lastInbound) : NaN;
  const remaining = Number.isFinite(timestamp)
    ? Math.max(
        0,
        Math.min(
          24 * 60,
          Math.ceil((timestamp + 24 * 60 * 60 * 1000 - now) / 60000),
        ),
      )
    : 0;
  return {
    open: remaining > 0,
    label:
      remaining > 0
        ? `${Math.floor(remaining / 60)
            .toString()
            .padStart(2, "0")}:${(remaining % 60).toString().padStart(2, "0")}`
        : "Expired",
    description:
      remaining > 0
        ? "Time remaining in the 24-hour customer reply window"
        : "The customer reply window has expired. Use an approved template to reply.",
  };
}
