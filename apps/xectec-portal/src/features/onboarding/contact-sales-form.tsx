"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Building2, CheckCircle2 } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CopyChip,
  FormField,
  Input,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  ValidationSummaryBanner,
  toast,
} from "@xectec/ui";
import { getErrorMessage } from "@/lib/api-error";
import type { CurrencyCode } from "@/lib/catalog-types";
import { useFormGuidance } from "@/lib/form-guidance";
import { portalApi } from "@/services/domains/portal.api";

const FIELD_ORDER = ["fullName", "workEmail", "organizationName", "estimatedUsers"] as const;
const FIELD_LABELS: Record<string, string> = {
  fullName: "Full name",
  workEmail: "Work email",
  organizationName: "Institution / Organization name",
  estimatedUsers: "Estimated users",
};

export function ContactSalesForm() {
  const searchParams = useSearchParams();
  const initialCurr = (searchParams.get("currency")?.toUpperCase() || "THB") as CurrencyCode;
  const initialSeats = Math.max(5, Number.parseInt(searchParams.get("seats") ?? "25", 10) || 25);

  const [fullName, setFullName] = React.useState("");
  const [workEmail, setWorkEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [organizationName, setOrganizationName] = React.useState("");
  const [countryCode, setCountryCode] = React.useState(
    initialCurr === "INR" ? "IN" : initialCurr === "USD" ? "US" : "TH"
  );
  const [currencyCode, setCurrencyCode] = React.useState<CurrencyCode>(
    ["THB", "INR", "USD"].includes(initialCurr) ? initialCurr : "THB"
  );
  const [estimatedUsers, setEstimatedUsers] = React.useState(initialSeats);
  const [notes, setNotes] = React.useState("");
  const [submittedId, setSubmittedId] = React.useState<string | null>(null);

  const guidance = useFormGuidance(FIELD_ORDER, FIELD_LABELS);

  const mutation = useMutation({
    mutationFn: () =>
      portalApi.createSalesInquiry({
        fullName: fullName.trim(),
        workEmail: workEmail.trim(),
        phone: phone.trim() || undefined,
        organizationName: organizationName.trim(),
        countryCode,
        planCode: "gold",
        estimatedUsers,
        billingCycle: "yearly",
        currencyCode,
        notes: notes.trim() || undefined,
      }),
    onSuccess: (res) => {
      setSubmittedId(res.id);
      toast.success("Enterprise Gold inquiry submitted!");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) errs.fullName = "Enter your full name.";
    if (!workEmail.includes("@")) errs.workEmail = "Enter a valid work email address.";
    if (organizationName.trim().length < 2) {
      errs.organizationName = "Enter your school or enterprise name.";
    }
    if (estimatedUsers < 5) {
      errs.estimatedUsers = "Gold Enterprise plans start at a minimum of 5 users.";
    }
    if (Object.keys(errs).length > 0) {
      guidance.reportErrors(errs);
      return;
    }
    guidance.clearAllErrors();
    mutation.mutate();
  };

  return (
    <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-10">
      <div className="xt-page-container max-w-3xl">
        <div className="mb-5">
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--xt-brand)] hover:text-[var(--xt-brand-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to plans &amp; pricing
          </Link>
        </div>

        <PageHeader
          eyebrow="Enterprise · Gold Tier"
          title="Request a Gold Institutional Deployment"
          subtitle="Includes 1–5 TB scalable storage, LMS, Knowledge Pack, Public Chat, remote & onsite support, and dedicated Partner & Product Relationship Management."
        />

        <Card className="mt-6" accentStrip featured={Boolean(submittedId)}>
          {submittedId ? (
            <CardContent className="space-y-4 py-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--xt-success-soft)] text-[var(--xt-success)]">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h2 className="font-heading text-xl font-bold text-[var(--xt-ink)]">
                Inquiry Received
              </h2>
              <p className="mx-auto max-w-md text-sm text-[var(--xt-ink-secondary)]">
                Our institutional onboarding team will review your requirements, configure your custom multi-year quote/invoice, and assign a dedicated regional app node.
              </p>
              <div className="flex justify-center">
                <CopyChip value={submittedId} label={`Ref: ${submittedId.slice(0, 12)}`} />
              </div>
              <div className="pt-3">
                <Button asChild variant="secondary">
                  <Link href="/pricing">Return to Plans &amp; Pricing</Link>
                </Button>
              </div>
            </CardContent>
          ) : (
            <>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[var(--xt-brand)]" />
                  Institutional Requirements
                </CardTitle>
                <CardDescription>
                  Submit your team size and integration requirements — Ops converts approved Gold leads into active workspaces in one click.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form noValidate onSubmit={handleSubmit} className="space-y-4">
                  <ValidationSummaryBanner
                    errors={guidance.summaryList}
                    onSelectField={guidance.focusField}
                  />

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField
                      id="fullName"
                      label="Contact full name"
                      required
                      error={guidance.errors.fullName}
                    >
                      <Input
                        id="fullName"
                        placeholder="Chancellor Malee"
                        value={fullName}
                        aria-invalid={Boolean(guidance.errors.fullName)}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          guidance.clearFieldError("fullName");
                        }}
                      />
                    </FormField>

                    <FormField
                      id="workEmail"
                      label="Work email"
                      required
                      error={guidance.errors.workEmail}
                    >
                      <Input
                        id="workEmail"
                        type="email"
                        placeholder="chancellor@university.ac.th"
                        value={workEmail}
                        aria-invalid={Boolean(guidance.errors.workEmail)}
                        onChange={(e) => {
                          setWorkEmail(e.target.value);
                          guidance.clearFieldError("workEmail");
                        }}
                      />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField
                      id="organizationName"
                      label="Institution / Organization name"
                      required
                      error={guidance.errors.organizationName}
                    >
                      <Input
                        id="organizationName"
                        placeholder="National University Thailand"
                        value={organizationName}
                        aria-invalid={Boolean(guidance.errors.organizationName)}
                        onChange={(e) => {
                          setOrganizationName(e.target.value);
                          guidance.clearFieldError("organizationName");
                        }}
                      />
                    </FormField>

                    <FormField id="sales-phone" label="Phone number" hint="Optional">
                      <Input
                        id="sales-phone"
                        type="tel"
                        placeholder="+66 2 123 4567"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <FormField
                      id="estimatedUsers"
                      label="Estimated users"
                      required
                      hint="Minimum 5 users"
                      error={guidance.errors.estimatedUsers}
                    >
                      <Input
                        id="estimatedUsers"
                        type="number"
                        min={5}
                        max={50000}
                        className="font-mono tabular-nums"
                        value={estimatedUsers}
                        aria-invalid={Boolean(guidance.errors.estimatedUsers)}
                        onChange={(e) => {
                          setEstimatedUsers(Number.parseInt(e.target.value, 10) || 5);
                          guidance.clearFieldError("estimatedUsers");
                        }}
                      />
                    </FormField>

                    <FormField id="sales-country" label="Country">
                      <Select value={countryCode} onValueChange={setCountryCode}>
                        <SelectTrigger id="sales-country">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="TH">Thailand (TH)</SelectItem>
                          <SelectItem value="IN">India (IN)</SelectItem>
                          <SelectItem value="US">United States (US)</SelectItem>
                          <SelectItem value="SG">Singapore (SG)</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField id="sales-currency" label="Preferred currency">
                      <Select
                        value={currencyCode}
                        onValueChange={(v) => setCurrencyCode(v as CurrencyCode)}
                      >
                        <SelectTrigger id="sales-currency">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="THB">฿ THB</SelectItem>
                          <SelectItem value="INR">₹ INR</SelectItem>
                          <SelectItem value="USD">$ USD</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                  </div>

                  <FormField
                    id="sales-notes"
                    label="Deployment & integration notes"
                    hint="Storage sizing (1–5 TB), LMS / IDP integration, onsite support requirements."
                  >
                    <Textarea
                      id="sales-notes"
                      placeholder="Tell us about your campus rollout timeline, LMS systems, and storage expectations..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </FormField>

                  <Button type="submit" size="lg" disabled={mutation.isPending}>
                    {mutation.isPending ? "Submitting inquiry..." : "Submit Gold Enterprise Request"}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </form>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </section>
  );
}
