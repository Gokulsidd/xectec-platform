import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { Button, Card, CardContent } from "@xectec/ui";

export default function AdminNotFoundPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <Card className="w-full max-w-md" accentStrip>
        <CardContent className="flex flex-col items-center py-10 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--xt-brand-soft)] text-[var(--xt-brand)]">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-heading text-lg font-bold text-[var(--xt-ink)]">
            Page not found
          </h1>
          <p className="mt-1.5 text-xs text-[var(--xt-ink-secondary)]">
            The requested Control Console route does not exist or may have moved.
          </p>
          <Button asChild className="mt-5" size="sm">
            <Link href="/">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Action Queue
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
