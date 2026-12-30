import type { CurrencyCode } from "@/lib/catalog-types";

const CURRENCY_META: Record<CurrencyCode, { symbol: string; locale: string }> = {
  THB: { symbol: "฿", locale: "th-TH" },
  INR: { symbol: "₹", locale: "en-IN" },
  USD: { symbol: "$", locale: "en-US" },
};

export function formatMinorCurrency(
  minor: number,
  currencyCode: string = "THB"
): string {
  const code = (currencyCode.toUpperCase() as CurrencyCode) in CURRENCY_META
    ? (currencyCode.toUpperCase() as CurrencyCode)
    : "THB";
  const { symbol, locale } = CURRENCY_META[code];
  const major = minor / 100;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: major % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
  return `${symbol}${formatted}`;
}

export function formatStorageBytes(bytes: number): string {
  if (bytes <= 0) return "0 GB";
  const tb = bytes / 1024 ** 4;
  if (tb >= 1) {
    return `${tb % 1 === 0 ? tb.toFixed(0) : tb.toFixed(2)} TB`;
  }
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) {
    return `${gb >= 100 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
  }
  const mb = bytes / 1024 ** 2;
  return `${Math.max(1, Math.round(mb))} MB`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}
