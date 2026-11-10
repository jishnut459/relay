import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "WhatsApp SaaS",
  description: "Multi-tenant WhatsApp support and automation platform",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
