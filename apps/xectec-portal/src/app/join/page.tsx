import type { Metadata } from "next";
import { Suspense } from "react";
import { JoinInviteWorkbench } from "@/features/onboarding/join-invite-workbench";

export const metadata: Metadata = {
  title: "Accept Team Invitation",
  description: "Join your organization's XecTec Enterprise Workspace.",
};

export default function JoinPage() {
  return (
    <Suspense fallback={null}>
      <JoinInviteWorkbench />
    </Suspense>
  );
}
