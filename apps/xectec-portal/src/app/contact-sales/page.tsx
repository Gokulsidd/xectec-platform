import { redirect } from "next/navigation";

export default function ContactSalesPage() {
  redirect("/signup?plan=gold&track=organization");
}
