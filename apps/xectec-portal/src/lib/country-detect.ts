export interface CountryOption {
  code: string;
  name: string;
  dialCode: string;
}

export const COUNTRIES: CountryOption[] = [
  { code: "TH", name: "Thailand", dialCode: "+66" },
  { code: "IN", name: "India", dialCode: "+91" },
  { code: "US", name: "United States", dialCode: "+1" },
  { code: "SG", name: "Singapore", dialCode: "+65" },
  { code: "MY", name: "Malaysia", dialCode: "+60" },
  { code: "AE", name: "United Arab Emirates", dialCode: "+971" },
  { code: "GB", name: "United Kingdom", dialCode: "+44" },
  { code: "AU", name: "Australia", dialCode: "+61" },
  { code: "CA", name: "Canada", dialCode: "+1" },
  { code: "ID", name: "Indonesia", dialCode: "+62" },
  { code: "PH", name: "Philippines", dialCode: "+63" },
  { code: "VN", name: "Vietnam", dialCode: "+84" },
  { code: "JP", name: "Japan", dialCode: "+81" },
  { code: "KR", name: "South Korea", dialCode: "+82" },
  { code: "DE", name: "Germany", dialCode: "+49" },
  { code: "FR", name: "France", dialCode: "+33" },
  { code: "NL", name: "Netherlands", dialCode: "+31" },
  { code: "SA", name: "Saudi Arabia", dialCode: "+966" },
  { code: "QA", name: "Qatar", dialCode: "+974" },
  { code: "NZ", name: "New Zealand", dialCode: "+64" },
];

const COUNTRY_CODES = new Set(COUNTRIES.map((c) => c.code));

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  "Asia/Bangkok": "TH",
  "Asia/Kolkata": "IN",
  "Asia/Calcutta": "IN",
  "Asia/Singapore": "SG",
  "Asia/Kuala_Lumpur": "MY",
  "Asia/Dubai": "AE",
  "Asia/Jakarta": "ID",
  "Asia/Makassar": "ID",
  "Asia/Jayapura": "ID",
  "Asia/Manila": "PH",
  "Asia/Ho_Chi_Minh": "VN",
  "Asia/Saigon": "VN",
  "Asia/Tokyo": "JP",
  "Asia/Seoul": "KR",
  "Asia/Riyadh": "SA",
  "Asia/Qatar": "QA",
  "Europe/London": "GB",
  "Europe/Berlin": "DE",
  "Europe/Paris": "FR",
  "Europe/Amsterdam": "NL",
  "Australia/Sydney": "AU",
  "Australia/Melbourne": "AU",
  "Australia/Brisbane": "AU",
  "Australia/Perth": "AU",
  "Pacific/Auckland": "NZ",
  "America/New_York": "US",
  "America/Chicago": "US",
  "America/Denver": "US",
  "America/Los_Angeles": "US",
  "America/Toronto": "CA",
  "America/Vancouver": "CA",
};

export function normalizeCountryCode(raw?: string | null): string | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  return COUNTRY_CODES.has(upper) ? upper : null;
}

export function getCountryByCode(code: string): CountryOption {
  const upper = code.trim().toUpperCase();
  return (
    COUNTRIES.find((c) => c.code === upper) ?? {
      code: upper || "TH",
      name: upper || "Thailand",
      dialCode: "+66",
    }
  );
}

/**
 * Zero-third-party country autodetection:
 * 1. Reverse-proxy country header (e.g. CF-IPCountry / X-Country-Code) if passed from SSR
 * 2. Browser IANA timezone (most reliable for actual physical location)
 * 3. Browser navigator.language region subtag (e.g. en-IN -> IN, th-TH -> TH)
 * 4. Default fallback ("TH")
 */
export function detectBrowserCountry(serverHint?: string | null): string {
  const fromServer = normalizeCountryCode(serverHint);
  if (fromServer) return fromServer;

  if (typeof window !== "undefined") {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && TIMEZONE_TO_COUNTRY[tz]) {
        return TIMEZONE_TO_COUNTRY[tz];
      }
    } catch {
      // ignore Intl failure
    }

    try {
      const langs = navigator.languages?.length
        ? navigator.languages
        : [navigator.language];
      for (const lang of langs) {
        if (!lang) continue;
        const parts = lang.split(/[-_]/);
        if (parts.length >= 2) {
          const region = normalizeCountryCode(parts[parts.length - 1]);
          if (region) return region;
        }
        if (parts[0]?.toLowerCase() === "th") return "TH";
        if (parts[0]?.toLowerCase() === "hi" || parts[0]?.toLowerCase() === "ta")
          return "IN";
      }
    } catch {
      // ignore navigator failure
    }
  }

  return "TH";
}
