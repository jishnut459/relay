import type { Metadata } from "next";
import { ContactLink, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Data deletion | Relay" };

export default function DataDeletionPage() {
  return (
    <LegalPage title="Data deletion">
      <p>
        You can ask us to delete your Relay account, your workspace or your
        WhatsApp connection data, including data received from Meta.
      </p>

      <h2>How to request deletion</h2>
      <ol>
        <li>
          Email <ContactLink /> with the subject “Data deletion request”.
        </li>
        <li>
          Send it from your account email. Name the workspace and say what to
          delete.
        </li>
        <li>
          We confirm your identity and, for a whole workspace, that you own it.
        </li>
        <li>
          We delete the data within 30 days and reply to confirm. Backup copies
          remain until they expire. We keep records only where the law requires
          it.
        </li>
      </ol>

      <h2>If you messaged a business that uses Relay</h2>
      <p>
        Ask that business to delete your conversation. You can also email{" "}
        <ContactLink /> with the business name and your WhatsApp number, and we
        will pass the request on and help complete it.
      </p>

      <h2>Stop Meta access</h2>
      <p>
        You can remove Relay in your Meta business settings. In the WhatsApp
        Business app, use Settings, Account, Business Platform, then Disconnect
        Account. This stops access but does not delete stored history, so send a
        request as well.
      </p>
    </LegalPage>
  );
}
