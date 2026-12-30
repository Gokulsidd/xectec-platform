import * as React from "react";
import { Skeleton } from "@xectec/ui";
import { SettingsPageView } from "@/features/settings/settings-page";

export default function AdminSettingsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-12 w-72" />
          <Skeleton className="h-10 w-full max-w-xl" />
          <Skeleton className="h-64 w-full" />
        </div>
      }
    >
      <SettingsPageView />
    </React.Suspense>
  );
}
