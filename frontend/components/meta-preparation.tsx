import { Check, Circle, ExternalLink, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { MetaSetup } from "@/lib/api";

export function MetaPreparation({
  setup,
  error,
  local,
}: {
  setup: MetaSetup | null;
  error: string;
  local: boolean;
}) {
  return (
    <details className="rounded-xl border bg-white" open={!local}>
      <summary className="cursor-pointer p-4 text-sm font-medium hover:bg-accent">
        Prepare a real WhatsApp connection
      </summary>
      <section
        aria-label="Meta connection readiness"
        className="border-t p-4 space-y-5"
      >
        <p className="text-sm font-medium">
          Administrator diagnostics and advanced manual setup
        </p>
        <div className="flex items-start gap-3">
          <ShieldCheck size={20} className="text-primary shrink-0 mt-1" />
          <div>
            <Badge variant="secondary">
              {local
                ? "Local demo mode"
                : setup?.ready
                  ? "Server ready for credentials"
                  : "Server setup required"}
            </Badge>
            <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
              {local
                ? "Keep testing without a business account. Real credentials are disabled in this environment."
                : "This checks server configuration. Meta account approval, phone registration and real message delivery still need verification."}
            </p>
          </div>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <h4 className="text-xs font-semibold mb-3">Your Meta account</h4>
            <ol className="text-xs text-muted-foreground space-y-2 list-decimal pl-4">
              <li>Create a Meta business app with WhatsApp.</li>
              <li>
                Prepare your WhatsApp business account and registered phone
                number.
              </li>
              <li>
                Get the phone ID, account ID and a token with the required
                WhatsApp permissions.
              </li>
              <li>
                Verify your public HTTPS webhook and message subscription.
              </li>
            </ol>
          </div>
          <div>
            <h4 className="text-xs font-semibold mb-3">
              Service configuration
            </h4>
            {error ? (
              <p className="text-xs text-destructive">{error}</p>
            ) : !setup ? (
              <p className="text-xs text-muted-foreground">
                Checking service configuration…
              </p>
            ) : (
              <ul className="space-y-2">
                {setup.checks.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 text-xs">
                    {c.ready && !local ? (
                      <Check size={13} className="text-primary" />
                    ) : (
                      <Circle size={12} className="text-muted-foreground" />
                    )}
                    <span className="flex-1">{c.label}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {local
                        ? "Live setup required"
                        : c.ready
                          ? "Configured"
                          : "Needs setup"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {setup?.signup_ready
            ? "Guided signup is configured. Your business retains ownership of its Meta account."
            : "Guided signup requires the Meta App ID and the Facebook Login for Business configuration ID."}
        </p>
        <a
          href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-primary font-medium underline-offset-4 hover:underline"
        >
          Official Meta setup guide <ExternalLink size={12} />
        </a>
      </section>
    </details>
  );
}
