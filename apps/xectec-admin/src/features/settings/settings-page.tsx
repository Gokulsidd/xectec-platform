"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  FileSearch,
  Layers,
  Server,
  ShieldCheck,
} from "lucide-react";
import {
  Button,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@xectec/ui";
import { AppNodesTab } from "./app-nodes-tab";
import { CatalogTab } from "./catalog-tab";
import { OutboxTab } from "./outbox-tab";
import { AuditLogTab, StaffRbacTab } from "./staff-audit-tabs";

const VALID_TABS = new Set(["nodes", "catalog", "outbox", "staff", "audit"]);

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
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform Governance & Infrastructure"
        title="Settings, Nodes, Catalog & Audit"
        subtitle="Manage regional App Workspace nodes (app1/app2), DB-versioned pricing tiers, transactional outbox delivery, internal RBAC staff, and immutable audit trails."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Action Queue
            </Link>
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="nodes" className="gap-1.5">
            <Server className="h-3.5 w-3.5" aria-hidden="true" />
            App Nodes
          </TabsTrigger>
          <TabsTrigger value="catalog" className="gap-1.5">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Plans &amp; Tax
          </TabsTrigger>
          <TabsTrigger value="outbox" className="gap-1.5">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            Outbox Sync
          </TabsTrigger>
          <TabsTrigger value="staff" className="gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Staff RBAC
          </TabsTrigger>
          <TabsTrigger value="audit" className="gap-1.5">
            <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
            Audit Log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="nodes">
          <AppNodesTab />
        </TabsContent>

        <TabsContent value="catalog">
          <CatalogTab />
        </TabsContent>

        <TabsContent value="outbox">
          <OutboxTab />
        </TabsContent>

        <TabsContent value="staff">
          <StaffRbacTab />
        </TabsContent>

        <TabsContent value="audit">
          <AuditLogTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
