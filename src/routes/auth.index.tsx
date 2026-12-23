import { useEffect, useState } from "react";

import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { consumeOAuthReturnError, startGoogleOAuth } from "@/lib/google-oauth";

import { useAuth } from "@/hooks/useAuth";
import { destinationAfterSignIn, intendedPathFromLocation } from "@/lib/post-signin";
import { Button } from "@/components/ui/button";
import { GoogleContinueButton, SigningInScreen } from "@/components/sign-in-progress";
import { useSignInProgress } from "@/hooks/useSignInProgress";
import { emailButtonLabel } from "@/lib/sign-in-progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApplicationSurface } from "@/lib/use-application-surface";
import { investorEntryPath } from "@/lib/investor-entry-path";
import { CLIENT_ORIGIN_DEFAULT } from "@/lib/app-origins";

export const Route = createFileRoute("/auth/")({
  head: () => ({
    meta: [
        { name: "robots", content: "noindex, nofollow" },
      { title: "Sign In | Harmonious" },
      {
        name: "description",
        content:
          "Sign in to Harmonious to track your application, review fund documents, manage your funds and complete your subscription.",
      },
      { property: "og:title", content: "Sign In | Harmonious" },
      { property: "og:description", content: "Access the Harmonious portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignInPage,
});

function SignInPage() {
  const navigate = useNavigate();
  const { session, loading } = useAuth();
  const progress = useSignInProgress(!loading && !!session);
  const attempt = progress.attempt;
  const applicationSurface = useApplicationSurface();
  const staff = applicationSurface === "ops";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [registerNext, setRegisterNext] = useState<string | null>(null);
  const [investorEntry, setInvestorEntry] = useState(false);
  useEffect(() => {
    setRegisterNext(intendedPathFromLocation(window.location.search));
    setInvestorEntry(!!investorEntryPath(window.location.search));
  }, []);

  useEffect(() => {
    if (loading || !session) return;
    let active = true;
    (async () => {
      const intended =
        typeof window === "undefined" ? null : intendedPathFromLocation(window.location.search);
      const to = await destinationAfterSignIn(session.user.id, intended ?? (staff ? "/ops" : "/home"));
      if (active) navigate({ to: to as never });
    })();
    return () => {
      active = false;
    };
  }, [loading, session, navigate, staff, attempt]);

  async function recordAttempt(address: string, success: boolean, reason?: string) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (success) {
        const { data: sess } = await supabase.auth.getSession();
        if (sess.session?.access_token) headers["Authorization"] = `Bearer ${sess.session.access_token}`;
      }
      await fetch("/api/public/login-attempt", {
        method: "POST",
        headers,
        body: JSON.stringify({ email: address, success, reason }),
      });
    } catch {
      /* logging must never block sign-in */
    }
  }

  useEffect(() => {
    const message = consumeOAuthReturnError();
    if (message) toast.error(message);
  }, []);

  async function signInWithGoogle() {
    progress.begin("google");
    // The page they originally asked for travels with them and is re-checked
    // by the server resolver on return - it never grants anything by itself.
    const intended =
      typeof window === "undefined" ? null : intendedPathFromLocation(window.location.search);
    const errorMessage = await startGoogleOAuth("/auth", intended);
    if (errorMessage) {
      void recordAttempt("google-oauth", false, errorMessage);
      toast.error(errorMessage);
      progress.end();
    }
    // Otherwise the browser is redirecting to Google; the session listener
    // above navigates to the right destination once we're back.
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    progress.begin("email");
    const address = email.trim();
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: address, password });
      if (error) throw error;
      void recordAttempt(address, true);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Authentication failed";
      void recordAttempt(address, false, message);
      toast.error(message);
    } finally {
      progress.end();
    }
  }

  if (progress.view !== "form") {
    return <SigningInScreen stalled={progress.view === "stalled"} onRetry={progress.retry} />;
  }

  return (
    <div>
      <h1 className="text-3xl">{staff ? "Operations sign in" : "Welcome back"}</h1>
      <p className="mt-2 text-muted-foreground">
        {staff ? "Sign in to your Harmonious staff workspace." : investorEntry ? "Sign in to complete your investment." : "Sign in to your client portal."}
      </p>

      <GoogleContinueButton pending={progress.pending} onClick={signInWithGoogle} />

      <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or use your email
        <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            maxLength={255}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link to="/auth/forgot" className="text-xs text-muted-foreground hover:underline">
              Forgot your password?
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            minLength={8}
            maxLength={72}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button type="submit" className="w-full" disabled={progress.pending !== null}>
          {emailButtonLabel(progress.pending, "Sign in")}
        </Button>
      </form>

      {investorEntry && !staff ? <Button className="mt-4 w-full" variant="outline" asChild><Link to="/auth/register" search={(registerNext ? { next: registerNext } : {}) as never}>Set up your account</Link></Button> : null}

      {staff && <p className="mt-6 text-sm text-muted-foreground">
        Signing in as a client?{" "}
        <a href={`${CLIENT_ORIGIN_DEFAULT}/auth`} className="font-medium text-foreground hover:underline">Open the client portal</a>
      </p>}

      {!investorEntry || staff ? <p className="mt-2 text-sm text-muted-foreground">
        Have an invitation?{" "}
        <Link
          to="/auth/register"
          search={(registerNext ? { next: registerNext } : {}) as never}
          className="font-medium text-foreground hover:underline"
        >
          Create your account
        </Link>
      </p> : null}

      {!staff ? <p className="mt-2 text-sm text-muted-foreground">
        Have a code from Harmonious?{" "}
        <Link to="/auth/confirm-code" className="font-medium text-foreground hover:underline">Confirm your account</Link>
      </p> : null}

      {!staff ? <p className="mt-2 text-sm text-muted-foreground">
        Trouble signing in?{" "}
        <Link to="/guides/sign-in" search={{ for: investorEntry ? "investor" : "client" }} className="font-medium text-foreground hover:underline">
          Read the sign-in guide
        </Link>
      </p> : null}
    </div>
  );
}
