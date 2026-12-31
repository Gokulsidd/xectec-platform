"use client";

import * as React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@xectec/ui";

interface ActionTooltipProps {
  label: string;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  children: React.ReactElement;
}

export function ActionTooltip({
  label,
  side = "bottom",
  align = "center",
  children,
}: ActionTooltipProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side={side}
        align={align}
        className="px-2.5 py-1 text-[11px] font-medium leading-snug"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
