import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { metaBillingUrl } from "@/lib/meta-billing";

/** Tells owners and admins that Meta refuses messages, and where to fix it. */
export function PaymentAlert({
  waba,
  busy,
  onFixed,
}: {
  waba?: string;
  busy: boolean;
  onFixed: () => void;
}) {
  return (
    <section role="alert" className="payment-alert">
      <div className="min-w-0">
        <p className="font-semibold">Meta is blocking your messages</p>
        <p className="payment-alert-detail text-sm">
          There is a payment problem, usually no balance or no payment method.
          Templates are not reaching customers.
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button asChild size="sm">
          <a
            href={metaBillingUrl(waba)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Fix in Meta <ArrowUpRight aria-hidden="true" />
          </a>
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="text-foreground"
          disabled={busy}
          onClick={onFixed}
        >
          I’ve fixed it
        </Button>
      </div>
    </section>
  );
}
