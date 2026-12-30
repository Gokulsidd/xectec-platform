import type { Metadata } from "next";
import {
  IBM_Plex_Mono,
  IBM_Plex_Sans,
  Plus_Jakarta_Sans,
} from "next/font/google";
import { AdminProviders } from "@/providers/admin-providers";
import { AdminShellGuard } from "@/components/shell/admin-shell";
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
    default: "XecTec Ops — Control Plane Console",
    template: "%s | XecTec Ops",
  },
  description:
    "Internal XecTec Operations, Finance Reference Verification, App Node Capacity & Subscription Control Console.",
};

export default function AdminRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-body)] antialiased selection:bg-[#0F6CBD]/15 selection:text-[#0C4E8C]">
        <AdminProviders>
          <AdminShellGuard>{children}</AdminShellGuard>
        </AdminProviders>
      </body>
    </html>
  );
}
