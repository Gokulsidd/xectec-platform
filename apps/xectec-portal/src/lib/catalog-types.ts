export type BillingCycle = "monthly" | "yearly";

export type PlanId = "individual" | "bronze" | "silver" | "gold" | "free";

export type PlanAccent = "individual" | "bronze" | "silver" | "gold" | "free";

export type PriceMode = "free" | "per_user" | "starting_at";

export type CurrencyCode = "THB" | "INR" | "USD";

export type MatrixIconKey =
  | "folder"
  | "message"
  | "search"
  | "chart"
  | "sparkles"
  | "shield";

export type MatrixCellValue = boolean | string;

export interface CurrencyInfo {
  code: CurrencyCode;
  symbol: string;
  locale: string;
}

export interface PlanPriceDisplay {
  mode: PriceMode;
  freeLabel?: string;
  prefix?: string;
  monthly: number;
  yearly: number;
  unit: string;
  savingsBadge?: string;
  billingNote: string;
}

export interface PlanSeatConstraints {
  minUsers: number;
  maxUsers: number | null;
  label: string;
}

export interface PlanCta {
  label: string;
  action: "signup" | "sales";
}

export interface PlanTier {
  id: PlanId;
  versionNumber?: number;
  name: string;
  badge: string | null;
  accent: PlanAccent;
  tagline: string;
  priceDisplay: PlanPriceDisplay;
  seatConstraints: PlanSeatConstraints;
  storage: string;
  storageGb?: number;
  trialDays?: number;
  termNote: string;
  popular: boolean;
  cta: PlanCta;
  highlightsHeading: string;
  highlights: string[];
  features?: Record<string, boolean>;
}

export interface MatrixRow {
  id: string;
  label: string;
  tooltip?: string;
  values: Partial<Record<PlanId, MatrixCellValue>>;
}

export interface MatrixCategory {
  id: string;
  name: string;
  icon: MatrixIconKey;
  rows: MatrixRow[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface PlanCatalog {
  version: string;
  brand: {
    name: string;
    tagline: string;
  };
  currency: CurrencyInfo;
  availableCurrencies?: CurrencyInfo[];
  tax?: {
    countryCode: string;
    taxName: string;
    rateBps: number;
  };
  billing: {
    defaultCycle: BillingCycle;
    monthlyLabel: string;
    yearlyLabel: string;
    yearlyBadge: string;
  };
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
  };
  footnote: string;
  plans: PlanTier[];
  matrixCategories: MatrixCategory[];
  faqs: FaqItem[];
}

export interface LoadedCatalogResult {
  catalog: PlanCatalog;
  source: "control-plane-db" | "fallback-snapshot";
  loadedAt: string;
}
