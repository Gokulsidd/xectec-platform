import { Suspense } from "react";
import { PaymentsQueueView } from "@/features/payments/payments-page";

export default function PaymentsPage() {
  return (
    <Suspense fallback={null}>
      <PaymentsQueueView />
    </Suspense>
  );
}
