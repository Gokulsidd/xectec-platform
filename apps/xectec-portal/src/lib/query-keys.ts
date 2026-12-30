export const portalQueryKeys = {
  me: ["portal", "me"] as const,
  catalog: (currency: string) => ["portal", "catalog", currency] as const,
  quotePreview: (
    plan: string,
    cycle: string,
    seats: number,
    currency: string
  ) => ["portal", "quote-preview", plan, cycle, seats, currency] as const,
  consoleOverview: (workspaceId?: string) =>
    ["portal", "console", "overview", workspaceId ?? "default"] as const,
  consoleMembers: (workspaceId?: string) =>
    ["portal", "console", "members", workspaceId ?? "default"] as const,
  inviteInfo: (token: string) => ["portal", "invite", token] as const,
};
