"use client";

import * as React from "react";
import { Server } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../primitives/select";

export interface AppNodeOption {
  id: string;
  code: string;
  displayName: string;
  launchUrl: string;
  regionCode: string;
  activeTenants: number;
  maxTenants: number;
  status: string;
}

export interface AppNodeCapacitySelectProps {
  nodes: AppNodeOption[];
  value?: string;
  onValueChange: (nodeId: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function AppNodeCapacitySelect({
  nodes,
  value,
  onValueChange,
  placeholder = "Select target app node...",
  disabled = false,
}: AppNodeCapacitySelectProps) {
  const recommendedId = React.useMemo(() => {
    const eligible = nodes.filter(
      (n) => n.status === "active" && n.activeTenants < n.maxTenants
    );
    if (eligible.length === 0) return null;
    return eligible.sort(
      (a, b) => a.activeTenants / a.maxTenants - b.activeTenants / b.maxTenants
    )[0]?.id;
  }, [nodes]);

  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger aria-label="Target App Node">
        <span className="flex items-center gap-2 truncate">
          <Server
            className="h-3.5 w-3.5 shrink-0 text-[var(--xt-brand)]"
            aria-hidden="true"
          />
          <SelectValue placeholder={placeholder} />
        </span>
      </SelectTrigger>
      <SelectContent>
        {nodes.map((node) => {
          const isFull =
            node.status !== "active" || node.activeTenants >= node.maxTenants;
          const pct = Math.round(
            (node.activeTenants / Math.max(1, node.maxTenants)) * 100
          );
          const tag = isFull
            ? node.status.toUpperCase()
            : node.id === recommendedId
              ? "Recommended"
              : pct >= 85
                ? "Nearly Full"
                : "Available";

          return (
            <SelectItem key={node.id} value={node.id} disabled={isFull}>
              <span className="flex items-center gap-2 font-mono text-xs tabular-nums">
                <span className="font-semibold text-[var(--xt-brand-deep)]">
                  {node.code}
                </span>
                <span className="font-sans font-medium text-[var(--xt-ink)]">
                  {node.launchUrl.replace(/^https?:\/\//, "")}
                </span>
                <span className="text-[var(--xt-ink-muted)]">
                  ({node.activeTenants}/{node.maxTenants} · {tag})
                </span>
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
