import { useState } from "react";

import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { confirmAccountWithCode } from "@/lib/account-confirm.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/confirm-code")({
  head: () => ({
    meta: [
      { name: "robots", content: "noindex, nofollow" },
      { title: "Confirm Your Account | Harmonious" },
      { name: "description", content: "Confirm your Harmonious account with the code Harmonious gave you by phone." },
    ],
  }),
  component: ConfirmCodePage,
});

function ConfirmCodePage() {
  const navigate = useNavigate();
  const confirm = useServerFn(confirmAccountWithCode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const address = email.trim();
      const result = await confirm({ data: { email: address, password, code } });
      if (!result.ok) { setError(result.error); return; }
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: address, password });
      // Confirmed either way; the sign-in page finishes the job and sends them to the right place.
      if (signInError) setError("Your account is confirmed. Please sign in.");
      navigate({ to: "/auth" });
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h1 className="text-3xl">Confirm your account</h1>
      <p className="mt-2 text-muted-foreground">
        If our confirmation email did not reach you, Harmonious can give you a code by phone. Enter it here with the email and password you chose.
      </p>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" required maxLength={255} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" autoComplete="current-password" required maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="code">Code from Harmonious</Label>
          <Input id="code" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} required maxLength={20} className="font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? "Please wait…" : "Confirm my account"}</Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">
        Already confirmed?{" "}
        <Link to="/auth" className="font-medium text-foreground hover:underline">Sign in</Link>
      </p>
    </div>
  );
}
