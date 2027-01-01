/** What to do about a message that was not sent, shown after the reason. */
export function failureHint(state: string, failure: string, agent: boolean) {
  if (state === "uncertain") return " · Resolve delivery before replying";
  if (state === "retrying") return " · Retrying automatically";
  if (failure.includes("payment problem"))
    return agent
      ? " · Tell a workspace admin, who can fix it in Meta"
      : " · Fix the payment in Meta, then send it again";
  // Reasons in full sentences already say what to do.
  return failure.endsWith(".") ? "" : " · Send a new reply to try again";
}
