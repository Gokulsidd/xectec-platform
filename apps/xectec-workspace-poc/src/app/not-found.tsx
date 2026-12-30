import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { Button, Card, CardContent } from "@xectec/ui";

export default function WorkspaceNotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md" accentStrip>
        <CardContent className="flex flex-col items-center py-10 text-center">
          <Compass
            className="h-9 w-9 text-[var(--xt-brand)]"
            aria-hidden="true"
          />
          <h1 className="mt-4 font-heading text-lg font-bold text-[var(--xt-ink)]">
            Workspace page not found
          </h1>
          <p className="mt-1.5 text-xs text-[var(--xt-ink-secondary)]">
            Return to the App Workspace node home screen.
          </p>
          <Button asChild size="sm" className="mt-5">
            <Link href="/">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Workspace
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
