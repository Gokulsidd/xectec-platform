export const adminQueryKeys = {
  me: ["admin", "me"] as const,
  overview: ["admin", "overview"] as const,
  workspaces: (filters: { search?: string; status?: string; plan?: string }) =>
    ["admin", "workspaces", filters] as const,
  workspaceDetail: (id: string) => ["admin", "workspace", id] as const,
  payments: (status?: string) => ["admin", "payments", status ?? "all"] as const,
  invoices: (status?: string) => ["admin", "invoices", status ?? "all"] as const,
  apiActivity: (category?: string) =>
    ["admin", "api-activity", category ?? "all"] as const,
  inquiries: (status?: string) => ["admin", "inquiries", status ?? "all"] as const,
  appNodes: ["admin", "app-nodes"] as const,
  catalogPlans: ["admin", "catalog-plans"] as const,
  taxRules: ["admin", "tax-rules"] as const,
  outbox: (status?: string) => ["admin", "outbox", status ?? "all"] as const,
  staff: ["admin", "staff"] as const,
  auditLogs: (action?: string) => ["admin", "audit-logs", action ?? "all"] as const,
};
