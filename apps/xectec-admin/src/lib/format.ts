const CURRENCIES: Record<string, { symbol: string; locale: string }> = {
  THB: { symbol: "฿", locale: "th-TH" },
  INR: { symbol: "₹", locale: "en-IN" },
  USD: { symbol: "$", locale: "en-US" },
};

export function formatMinor(minor: number, currencyCode = "THB"): string {
  const meta = CURRENCIES[currencyCode.toUpperCase()] ?? CURRENCIES.THB;
  const major = minor / 100;
  return `${meta.symbol}${new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: major % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 GB";
  const tb = bytes / 1024 ** 4;
  if (tb >= 1) return `${tb % 1 === 0 ? tb.toFixed(0) : tb.toFixed(2)} TB`;
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb >= 100 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}
