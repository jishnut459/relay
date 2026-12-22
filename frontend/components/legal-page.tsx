import Link from "next/link";

export const CONTACT_EMAIL = "t.jishnu4599@gmail.com";

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

export function LegalPage({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-6 py-12 text-sm leading-6 [&_a]:underline [&_h2]:pt-4 [&_h2]:text-base [&_h2]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-muted-foreground">
        Relay Customer Support. Last updated 22 December 2026.
      </p>
      {children}
      <nav className="flex gap-4 border-t pt-6">
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/data-deletion">Data deletion</Link>
      </nav>
    </main>
  );
}
