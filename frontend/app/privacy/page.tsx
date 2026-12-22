import type { Metadata } from "next";
import Link from "next/link";
import { ContactLink, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy policy | Relay" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        Relay is a customer support inbox for businesses that use the official
        WhatsApp Business Platform. Relay is operated from Kozhikode, Kerala,
        India. Contact us at <ContactLink />.
      </p>

      <h2>Who is responsible for data</h2>
      <p>
        We are responsible for the account data of people who sign up to Relay.
        Each business that uses Relay is responsible for its customer
        conversations. We process those conversations on its behalf. If you
        messaged a business, contact that business first.
      </p>

      <h2>Data we collect</h2>
      <ul>
        <li>Account data: name, email address and a hashed password.</li>
        <li>Workspace data: business details, teams, roles and invitations.</li>
        <li>
          Data from Meta: WhatsApp Business account and phone number
          identifiers, access tokens (stored encrypted), and message templates.
        </li>
        <li>
          Conversation data: customer phone numbers, names, messages, attached
          files and delivery status.
        </li>
        <li>
          Data synced from the WhatsApp Business app, if the business connects
          it: contacts and, with its permission, past messages.
        </li>
        <li>
          Usage data: an audit history of actions, and team member activity used
          for performance reports.
        </li>
      </ul>

      <h2>How we use data</h2>
      <p>
        We use data only to provide, secure and support Relay: to sign you in,
        send and receive WhatsApp messages, route conversations, report on team
        work and send account emails. We do not sell data or use it for
        advertising.
      </p>

      <h2>Who receives data</h2>
      <p>
        Messages, templates and account details pass through Meta, under Meta’s
        own terms and privacy policy. Our hosting and email delivery providers
        process data to run the service. We also disclose data when the law
        requires it.
      </p>

      <h2>Cookies</h2>
      <p>
        Relay sets a sign-in session cookie. It sets no advertising cookies.
      </p>

      <h2>Retention and security</h2>
      <p>
        We keep workspace data while the account is active, or until deletion is
        requested. Disconnecting a WhatsApp number stops new messages but keeps
        the history. Deleted data can remain in backups until those backups
        expire. Access is limited by workspace and role. No system is completely
        secure.
      </p>

      <h2>Your rights</h2>
      <p>
        You can ask to access, correct or delete your personal data. See{" "}
        <Link href="/data-deletion">data deletion</Link> or email{" "}
        <ContactLink />.
      </p>

      <h2>Changes</h2>
      <p>We publish changes on this page and update the date above.</p>
    </LegalPage>
  );
}
