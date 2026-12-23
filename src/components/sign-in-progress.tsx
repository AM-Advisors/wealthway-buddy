import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { googleButtonLabel, type SignInPending } from "@/lib/sign-in-progress";

/** Replaces the sign-in form while the account is checked and the workspace opens. */
export function SigningInScreen({ stalled, onRetry }: { stalled: boolean; onRetry: () => void }) {
  return (
    <div role="status" aria-live="polite" className="py-10 text-center">
      {stalled ? null : <Loader2 aria-hidden="true" className="mx-auto h-8 w-8 animate-spin text-primary" />}
      <h1 className="mt-6 text-3xl">{stalled ? "This is taking longer than usual" : "Signing you in…"}</h1>
      <p className="mt-3 text-muted-foreground">
        {stalled
          ? "You are signed in, but your workspace has not opened yet. Check your connection and try again."
          : "Checking your account and opening your workspace."}
      </p>
      {stalled ? (
        <Button type="button" className="mt-6" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/** Google button that carries its own loading message. */
export function GoogleContinueButton({ pending, onClick }: { pending: SignInPending; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      className="mt-8 w-full"
      disabled={pending !== null}
      aria-busy={pending === "google"}
      onClick={onClick}
    >
      {pending === "google" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
      {googleButtonLabel(pending)}
    </Button>
  );
}
