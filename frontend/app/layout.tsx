import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";

const inter = localFont({
  src: "./fonts/InterVariable.woff2",
  variable: "--relay-font",
  weight: "100 900",
  display: "swap",
});

const geist = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--relay-geist",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: "WhatsApp SaaS",
  description: "Multi-tenant WhatsApp customer support platform",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={[inter.variable, geist.variable].join(" ")}>
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
