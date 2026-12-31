"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  FileSearch,
  Layers,
  Server,
  ShieldCheck,
} from "lucide-react";
import { Tabs, TabsContent, cn } from "@xectec/ui";
import { AdminPageBar } from "@/components/shell/admin-page-bar";
import { AppNodesTab } from "./app-nodes-tab";
import { CatalogTab } from "./catalog-tab";
import { OutboxTab } from "./outbox-tab";
import { AuditLogTab, StaffRbacTab } from "./staff-audit-tabs";

const SETTINGS_TABS = [
  { id: "nodes", label: "App Nodes", icon: Server },
  { id: "catalog", label: "Plans & Tax", icon: Layers },
  { id: "outbox", label: "Outbox", icon: Activity },
  { id: "staff", label: "Staff RBAC", icon: ShieldCheck },
  { id: "audit", label: "Audit Log", icon: FileSearch },
] as const;

const VALID_TABS = new Set<string>(SETTINGS_TABS.map((t) => t.id));

export function SettingsPageView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get("tab") ?? "nodes";
  const activeTab = VALID_TABS.has(requested) ? requested : "nodes";

  function handleTabChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "nodes") {
      params.delete("tab");
    } else {
      params.set("tab", next);
    }
    const qs = params.toString();
    router.replace(qs ? `/settings?${qs}` : "/settings", { scroll: false });
  }

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-3">
      <div className="border-b border-[#cfd8e3]">
        <AdminPageBar title="Settings" className="border-b-0 pb-2" />
        <nav
          aria-label="Settings sections"
          role="tablist"
          className="xt-no-scrollbar -mb-px flex items-center gap-1 overflow-x-auto"
        >
          {SETTINGS_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(t.id)}
                className={cn(
                  "relative inline-flex h-8.5 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[12.5px] transition-colors",
                  active
                    ? "font-semibold text-[#0f172a]"
                    : "font-medium text-[#64748b] hover:text-[#0f172a]"
                )}
              >
                <Icon
                  className={cn("h-3.5 w-3.5", active ? "text-[#0f6cbd]" : "text-[#94a3b8]")}
                  aria-hidden="true"
                />
                <span>{t.label}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-1 bottom-0 h-[2px] bg-[#0f6cbd]"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <TabsContent value="nodes" className="mt-0">
        <AppNodesTab />
      </TabsContent>

      <TabsContent value="catalog" className="mt-0">
        <CatalogTab />
      </TabsContent>

      <TabsContent value="outbox" className="mt-0">
        <OutboxTab />
      </TabsContent>

      <TabsContent value="staff" className="mt-0">
        <StaffRbacTab />
      </TabsContent>

      <TabsContent value="audit" className="mt-0">
        <AuditLogTab />
      </TabsContent>
    </Tabs>
  );
}
