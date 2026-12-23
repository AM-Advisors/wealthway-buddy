import { useEffect, useState } from "react";

import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { checkInviteEligibility } from "@/lib/portal-access.functions";

import { supabase } from "@/integrations/supabase/client";
import { consumeOAuthReturnError, startGoogleOAuth } from "@/lib/google-oauth";

import { Button } from "@/components/ui/button";
import { GoogleContinueButton } from "@/components/sign-in-progress";
import { useSignInProgress } from "@/hooks/useSignInProgress";
import { emailButtonLabel } from "@/lib/sign-in-progress";
import { Input } from "@/components/ui/input";
import { investorEntryPath } from "@/lib/investor-entry-path";
import { recallFundLink } from "@/lib/remembered-fund-link";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/register")({
  head: () => ({
    meta: [
        { name: "robots", content: "noindex, nofollow" },
      { title: "Create Your Investor Account | Harmonious" },
      {
        name: "description",
        content:
          "Create the Harmonious investor account that matches your fund invitation and begin your onboarding.",
      },
      { property: "og:title", content: "Create Your Investor Account | Harmonious" },
      {
        property: "og:description",
        content: "Register with the email address your fund invitation was sent to.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegisterPage,
});

function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const progress = useSignInProgress(false);
  const [sent, setSent] = useState(false);
  const [next, setNext] = useState<string | null>(null);
  // The fund link they arrived from, or the one opened in this browser a moment ago.
  useEffect(() => {
    const fromUrl = investorEntryPath(window.location.search);
    const remembered = recallFundLink();
    setNext(fromUrl ?? (remembered ? `/join/${remembered}` : null));
  }, []);
  const checkEligibility = useServerFn(checkInviteEligibility);

  useEffect(() => {
    const message = consumeOAuthReturnError();
    if (message) toast.error(message);
  }, []);

  async function signUpWithGoogle() {
    progress.begin("google");
    const errorMessage = await startGoogleOAuth("/auth", next);
    if (errorMessage) {
      toast.error(errorMessage);
      progress.end();
    }
    // Otherwise the browser is redirecting to Google; the session listener
    // on the sign-in page finishes registration once we're back.
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    progress.begin("email");
    try {
      const check = await checkEligibility({ data: { email: email.trim(), next } });
      if (!check.eligible) {
        toast.error(
          "reason" in check && check.reason === "different_login"
            ? "This email is connected to an account that signs in with a different address. Ask Harmonious to update your email, then sign in."
            : "We could not find a fund invitation for that email address. Check the spelling, use the address your invitation was sent to, or open your fund's link and set up your account from there.",
        );
        return;
      }
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          // An investor who arrived from their onboarding link returns straight to it.
          emailRedirectTo: `${window.location.origin}${next ?? "/onboarding/kyc"}`,
        },
      });
      if (error) throw error;
      setSent(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "We could not create that account");
    } finally {
      progress.end();
    }
  }

  if (sent) {
    return (
      <div>
        <h1 className="text-3xl">Check your email</h1>
        <p className="mt-3 text-muted-foreground">
          We sent a confirmation link to <span className="text-foreground">{email.trim()}</span>.
          Open it to confirm your address, and your onboarding will begin.
        </p>
        <p className="mt-6 text-sm text-muted-foreground">
          Already confirmed?{" "}
          <Link to="/auth" search={(next ? { next } : {}) as never} className="font-medium text-foreground hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl">Create your account</h1>
      <p className="mt-2 text-muted-foreground">
        {next?.startsWith("/join/")
          ? "Set up your Harmonious account to continue with your fund. Use the email address you want to invest with."
          : "Use the email address your fund invitation was sent to, so we can match you to the right fund."}
      </p>

      <GoogleContinueButton pending={progress.pending} onClick={signUpWithGoogle} />

      <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or use your email
        <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="reg-email">Email</Label>
          <Input
            id="reg-email"
            type="email"
            autoComplete="email"
            required
            maxLength={255}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="reg-password">Choose a password</Label>
          <Input
            id="reg-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">At least 8 characters.</p>
        </div>
        <Button type="submit" className="w-full" disabled={progress.pending !== null}>
          {emailButtonLabel(progress.pending, "Create account", "Creating your account…")}
        </Button>
      </form>

      <p className="mt-6 text-sm text-muted-foreground">
        Already registered?{" "}
        <Link to="/auth" search={(next ? { next } : {}) as never} className="font-medium text-foreground hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

