import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Plus_Jakarta_Sans } from "next/font/google";
import { WorkspaceProviders } from "@/providers/workspace-providers";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "XecTec App Workspace — Reference Node",
  description:
    "Production-protocol App Workspace POC demonstrating regional node routing, offline Ed25519 JWKS verification, 4-Gate enforcement, HMAC webhooks, and embedded Settings.",
};

export default function WorkspaceRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen bg-[var(--xt-surface-canvas)] text-[var(--xt-ink)] antialiased">
        <WorkspaceProviders>{children}</WorkspaceProviders>
      </body>
    </html>
  );
}
