import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginWorkbench } from "@/features/auth/login-workbench";

export const metadata: Metadata = {
  title: "Sign In",
  description: "Sign in to manage your XecTec workspace subscription and team.",
};

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginWorkbench />
    </Suspense>
  );
}
