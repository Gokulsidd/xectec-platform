import type { Metadata } from "next";
import { Suspense } from "react";
import {
  IBM_Plex_Mono,
  IBM_Plex_Sans,
  Plus_Jakarta_Sans,
} from "next/font/google";
import { PortalProviders } from "@/providers/portal-providers";
import { PortalAuthGuard } from "@/components/shared/portal-auth-guard";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "XecTec — Enterprise Pricing & Plans",
    template: "%s | XecTec",
  },
  description:
    "Enterprise document management, AI document chat, reporting, and automated classification plans for organizations and institutions.",
  icons: {
    icon: "/xectec-icon.png",
    apple: "/xectec-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen flex flex-col bg-[var(--xt-canvas)] text-[var(--xt-ink-body)] antialiased selection:bg-[#0F6CBD]/15 selection:text-[#0C4E8C]">
        <PortalProviders>
          <Navbar />
          <main className="flex-1">
            <Suspense fallback={null}>
              <PortalAuthGuard>{children}</PortalAuthGuard>
            </Suspense>
          </main>
          <Footer />
        </PortalProviders>
      </body>
    </html>
  );
}
