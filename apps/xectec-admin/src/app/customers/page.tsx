import { Suspense } from "react";
import { CustomersPageView } from "@/features/customers/customers-page";

export default function CustomersPage() {
  return (
    <Suspense fallback={null}>
      <CustomersPageView />
    </Suspense>
  );
}
