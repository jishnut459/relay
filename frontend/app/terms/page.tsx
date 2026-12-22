import type { Metadata } from "next";
import Link from "next/link";
import { ContactLink, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of service | Relay" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service">
      <p>
        By using Relay you agree to these terms. Relay is operated from
        Kozhikode, Kerala, India.
      </p>

      <h2>Your account</h2>
      <p>
        Give accurate information and keep your password safe. You are
        responsible for what your team does in your workspace.
      </p>

      <h2>WhatsApp and Meta</h2>
      <ul>
        <li>You own your Meta business account and WhatsApp number.</li>
        <li>
          Follow Meta’s terms and the WhatsApp Business Messaging Policy,
          including opt-in rules.
        </li>
        <li>You pay Meta’s messaging charges directly to Meta.</li>
        <li>
          Meta can limit or suspend access. We do not control that decision.
        </li>
      </ul>

      <h2>Acceptable use</h2>
      <p>
        Do not use Relay for spam, unlawful content, fraud, or to access another
        workspace. We can suspend accounts that break these terms.
      </p>

      <h2>Your data</h2>
      <p>
        Your business keeps ownership of its data. Our{" "}
        <Link href="/privacy">privacy policy</Link> explains how we handle it.
      </p>

      <h2>Service and liability</h2>
      <p>
        Relay is provided as is, without a guarantee of uninterrupted service or
        message delivery. To the extent the law allows, we are not liable for
        indirect or consequential loss.
      </p>

      <h2>Ending and changes</h2>
      <p>
        You can stop using Relay at any time and request deletion. We publish
        changes on this page. Indian law applies to these terms.
      </p>

      <h2>Contact</h2>
      <p>
        <ContactLink />
      </p>
    </LegalPage>
  );
}
