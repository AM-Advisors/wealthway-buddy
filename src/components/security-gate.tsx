import { isStaffSurface } from "@/lib/host-routing";
import { canEnrollPasskey } from "@/lib/passkeys";
import { noteGateShown, takeGateStage, type GateAuth } from "@/lib/mfa-stage";
import { PageLoading } from "@/components/page-loading";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { generateRecoveryCodes, logSecurityEvent, useRecoveryCode } from "@/lib/account-security.functions";
import { getMfaEmailStatusFn, sendMfaLoginEmailCodeFn, setMfaPreferenceFn, verifyMfaLoginEmailCodeFn } from "@/lib/mfa-ease.functions";

const IDLE_MS = 30 * 60_000;
const WARN_MS = 2 * 60_000;
const SENSITIVE = /(bank|wire|sign|tax|access|payment|distribution|approv|document|download|kyc|identity)/i;

function deviceId() {
  try {
    let id = localStorage.getItem("hm-device-id");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("hm-device-id", id);
    }
    return id;
  } catch {
    return undefined;
  }
}

type Gps = { lat?: number; lng?: number; accuracy?: number; gpsDeclined?: boolean };
let gpsCache: Gps | null = null;
function getGps(): Promise<Gps> {
  if (gpsCache) return Promise.resolve(gpsCache);
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve((gpsCache = { gpsDeclined: true }));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve(
          (gpsCache = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
        ),
      () => resolve((gpsCache = { gpsDeclined: true })),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 5 * 60_000 },
    );
  });
}

type Stage = "loading" | "setup" | "verify" | "email" | "error" | "codes" | "ok";

export function SecurityGate({
  children,
  onSignOut,
  auth = supabase.auth as unknown as GateAuth,
}: {
  children: ReactNode;
  onSignOut: () => void;
  /** Only the QA sandbox overrides this, with a fictional sign-in service. */
  auth?: GateAuth;
}) {
  const [stage, setStage] = useState<Stage>("loading");
  const [codes, setCodes] = useState<string[]>([]);
  const log = useServerFn(logSecurityEvent);
  const emailStatus = useServerFn(getMfaEmailStatusFn);
  // Where to return when someone leaves the email option ("setup" or "verify").
  const [emailBack, setEmailBack] = useState<"setup" | "verify">("verify");

  const check = useCallback(async () => {
    // Only the real sign-in service can have a head start, matched to this exact session.
    const key = auth === (supabase.auth as unknown as GateAuth)
      ? (await supabase.auth.getSession()).data.session?.access_token ?? null
      : null;
    const next = await takeGateStage(auth, key);
    if (next === "ok") return setStage((s) => (s === "codes" ? s : "ok"));
    // Email verification is a full alternative: a session cleared by an emailed code
    // enters exactly as an authenticator-verified one does.
    if ((next === "verify" || next === "setup") && key) {
      try {
        const st = await emailStatus();
        if (st.cleared) return setStage("ok");
        if (st.preferred === "email") { setEmailBack(next); return setStage("email"); }
      } catch {
        /* the authenticator path still works */
      }
    }
    setStage(next);
  }, [auth]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => noteGateShown(), []);

  const send = useCallback(
    async (eventType: string, extra: Record<string, unknown> = {}) => {
      try {
        const gps = await getGps();
        const res = await log({
          data: { eventType, deviceId: deviceId(), path: window.location.pathname, ...gps, ...extra } as never,
        });
        if (res?.signOut) {
          toast.error("This session was signed out for security.");
          onSignOut();
        }
      } catch {
        /* logging never blocks the user */
      }
    },
    [log, onSignOut],
  );

  if (stage === "loading")
    return <PageLoading label="Checking sign-in security" />;
  if (stage === "error")
    return (
      <Shell onSignOut={onSignOut}>
        <Card>
          <CardHeader>
            <CardTitle className="font-heading">We couldn't check your sign-in security</CardTitle>
            <CardDescription>
              Your second sign-in step is still required. Check your connection and try again.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button className="w-full" onClick={() => { setStage("loading"); void check(); }}>
              Try again
            </Button>
          </CardContent>
        </Card>
      </Shell>
    );
  if (stage === "setup")
    return (
      <Shell onSignOut={onSignOut}>
        <MfaSetup
          auth={auth}
          onEmail={key0(auth) ? () => { setEmailBack("setup"); setStage("email"); } : undefined}
          onDone={async () => {
            await auth.refreshSession();
            void send("mfa_enrolled");
            try {
              const r = await generateRecoveryCodes();
              setCodes(r.codes);
              setStage("codes");
            } catch {
              setStage("ok");
            }
          }}
        />
      </Shell>
    );
  if (stage === "verify")
    return (
      <Shell onSignOut={onSignOut}>
        <MfaVerify
          auth={auth}
          onEmail={key0(auth) ? () => { setEmailBack("verify"); setStage("email"); } : undefined}
          onDone={async () => {
            await auth.refreshSession();
            void send("mfa_verified");
            setStage("ok");
          }}
          onFail={() => void send("mfa_failed")}
          onRecovered={async () => {
            await auth.refreshSession();
            setStage("setup");
          }}
        />
      </Shell>
    );
  if (stage === "email")
    return (
      <Shell onSignOut={onSignOut}>
        <EmailCodeVerify
          onBack={() => setStage(emailBack)}
          onDone={() => {
            void send("mfa_verified", { method: "email_otp" });
            setStage("ok");
          }}
          onFail={() => void send("mfa_failed", { method: "email_otp" })}
        />
      </Shell>
    );
  if (stage === "codes")
    return (
      <Shell onSignOut={onSignOut}>
        <RecoveryCodes codes={codes} onDone={() => setStage("ok")} />
      </Shell>
    );
  return (
    <>
      <ActivityTracker send={send} onSignOut={onSignOut} />
      {children}
    </>
  );
}

function Shell({ children, onSignOut }: { children: ReactNode; onSignOut: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-4">
        {children}
        <Button variant="ghost" className="w-full" onClick={onSignOut}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

const passkeysSupported = () => typeof window !== "undefined" && !!window.PublicKeyCredential;

/** Email codes need the real sign-in service; the QA sandbox's fictional one has no server session. */
function key0(auth: GateAuth) {
  return auth === (supabase.auth as unknown as GateAuth);
}

function EmailCodeVerify({ onDone, onFail, onBack }: { onDone: () => void; onFail: () => void; onBack: () => void }) {
  const status = useServerFn(getMfaEmailStatusFn);
  const sendCode = useServerFn(sendMfaLoginEmailCodeFn);
  const verify = useServerFn(verifyMfaLoginEmailCodeFn);
  const setPref = useServerFn(setMfaPreferenceFn);
  const [to, setTo] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void status().then((s) => { setTo(s.to); setWait(s.waitSeconds); setRemember(s.preferred === "email"); }).catch(() => {});
  }, [status]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function request() {
    setBusy(true);
    try {
      const r = await sendCode();
      if (r.to) setTo(r.to);
      setSent(true);
      setCode("");
      setWait(60);
      toast.success(`Code sent to ${r.to ?? "your email"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The code didn't send. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    try {
      await verify({ data: { code: code.trim(), remember } });
      if (!remember) await setPref({ data: { method: "totp" } }).catch(() => {});
      onDone();
    } catch (e) {
      onFail();
      toast.error(e instanceof Error ? e.message : "That code is not correct.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Verify with your email</CardTitle>
        <CardDescription>
          {sent
            ? <>We sent a 6-digit code to <strong>{to ?? "your email"}</strong>. It expires in 10 minutes and works once.</>
            : <>We'll send a 6-digit code to <strong>{to ?? "your email"}</strong>.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!sent ? (
          <Button className="w-full" disabled={busy || wait > 0} onClick={request}>
            {wait > 0 ? `Send code in ${wait}s` : "Send code"}
          </Button>
        ) : (
          <div className="space-y-3">
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code from your email"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
            <Button className="w-full" disabled={busy || code.length !== 6} onClick={confirm}>
              Verify code
            </Button>
            <Button variant="outline" className="w-full" disabled={busy || wait > 0} onClick={request}>
              {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
            </Button>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Use email verification by default
        </label>
        <Button variant="link" className="w-full" onClick={onBack}>
          Use an authenticator app instead
        </Button>
      </CardContent>
    </Card>
  );
}

function MfaSetup({ onDone, auth, onEmail }: { onDone: () => void; auth: GateAuth; onEmail?: (() => void) | undefined }) {
  const [totp, setTotp] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function addPasskey() {
    setBusy(true);
    const { error } = await auth.mfa.webauthn!.register({ friendlyName: `Passkey ${new Date().toLocaleDateString()}` });
    setBusy(false);
    if (error) { toast.error("Passkey setup didn't finish. Try again or use an authenticator app."); return; }
    onDone();
  }

  async function startTotp() {
    setBusy(true);
    const { data, error } = await auth.mfa.enroll({ factorType: "totp", issuer: "Harmonious", friendlyName: `Authenticator ${Date.now()}` });
    setBusy(false);
    if (error || !data) { toast.error("Couldn't start authenticator setup."); return; }
    setTotp({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function confirmTotp() {
    if (!totp) return;
    setBusy(true);
    const { error } = await auth.mfa.challengeAndVerify({ factorId: totp.id, code: code.trim() });
    setBusy(false);
    if (error) { toast.error("That code didn't match. Check the app and try again."); return; }
    onDone();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Protect your account</CardTitle>
        <CardDescription>
          Harmonious requires a second step at every sign-in.{" "}
          {canEnrollPasskey() && auth.mfa.webauthn ? "Choose a passkey or an authenticator app." : "Set up an authenticator app such as Google Authenticator, 1Password or Authy."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!totp && (
          <>
            {canEnrollPasskey() && auth.mfa.webauthn && (
              <Button className="w-full" disabled={busy} onClick={addPasskey}>
                Use a passkey (Face ID, Touch ID, Windows Hello)
              </Button>
            )}
            <Button variant="outline" className="w-full" disabled={busy} onClick={startTotp}>
              Use an authenticator app
            </Button>
            {onEmail && (
              <Button variant="outline" className="w-full" disabled={busy} onClick={onEmail}>
                Use email verification
              </Button>
            )}
          </>
        )}
        {totp && (
          <div className="space-y-3">
            <p className="text-sm">Scan this code with Google Authenticator, 1Password, Authy or similar.</p>
            <img src={totp.qr} alt="Authenticator QR code" className="mx-auto h-48 w-48 bg-card" />
            <p className="break-all text-center text-xs text-muted-foreground">Or enter: {totp.secret}</p>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <Button className="w-full" disabled={busy || code.trim().length < 6} onClick={confirmTotp}>
              Confirm
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MfaVerify({
  auth,
  onDone,
  onFail,
  onRecovered,
  onEmail,
}: {
  auth: GateAuth;
  onEmail?: (() => void) | undefined;
  onDone: () => void;
  onFail: () => void;
  onRecovered: () => void;
}) {
  const [factors, setFactors] = useState<{ id: string; factor_type: string; friendly_name?: string | null }[]>([]);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");
  const [showRecovery, setShowRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const useCode = useServerFn(useRecoveryCode);

  useEffect(() => {
    void auth.mfa.listFactors().then(({ data }) => {
      setFactors(((data?.all ?? []) as any[]).filter((f) => f.status === "verified"));
    });
  }, [auth]);

  const passkey = factors.find((f) => f.factor_type === "webauthn");
  const totp = factors.find((f) => f.factor_type === "totp");

  async function viaPasskey() {
    if (!passkey) return;
    setBusy(true);
    const { error } = await auth.mfa.webauthn!.authenticate({ factorId: passkey.id });
    setBusy(false);
    if (error) {
      onFail();
      { toast.error("Passkey check didn't finish."); return; }
    }
    onDone();
  }

  async function viaTotp() {
    if (!totp) return;
    setBusy(true);
    // An account can hold more than one authenticator entry; try each before rejecting the code.
    let error: unknown = null;
    for (const f of factors.filter((x) => x.factor_type === "totp")) {
      ({ error } = await auth.mfa.challengeAndVerify({ factorId: f.id, code: code.trim() }));
      if (!error) break;
    }
    setBusy(false);
    if (error) {
      onFail();
      { toast.error("That code didn't match."); return; }
    }
    onDone();
  }

  async function viaRecovery() {
    setBusy(true);
    const r = await useCode({ data: { code: recovery } }).catch(() => ({ ok: false }));
    setBusy(false);
    if (!r.ok) { toast.error("That recovery code isn't valid."); return; }
    toast.success("Recovery code accepted. Set up a new second step now.");
    onRecovered();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Confirm it's you</CardTitle>
        <CardDescription>
          {totp
            ? "Enter the 6-digit code from your authenticator app (such as Google Authenticator, 1Password, or Authy) to continue."
            : "Complete your second sign-in step to continue."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {passkey && passkeysSupported() && (
          <Button className="w-full" disabled={busy} onClick={viaPasskey}>
            Use passkey
          </Button>
        )}
        {totp && (
          <div className="space-y-2">
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code from your authenticator app"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <Button variant={passkey ? "outline" : "default"} className="w-full" disabled={busy || code.trim().length < 6} onClick={viaTotp}>
              Verify code
            </Button>
          </div>
        )}
        {onEmail && (
          <Button variant="outline" className="w-full" disabled={busy} onClick={onEmail}>
            Send a code to my email instead
          </Button>
        )}
        {!showRecovery ? (
          <Button variant="link" className="w-full" onClick={() => setShowRecovery(true)}>
            Lost access? Use a recovery code
          </Button>
        ) : (
          <div className="space-y-2">
            <Input placeholder="XXXXX-XXXXX" value={recovery} onChange={(e) => setRecovery(e.target.value)} />
            <Button variant="outline" className="w-full" disabled={busy || recovery.length < 6} onClick={viaRecovery}>
              Use recovery code
            </Button>
            <p className="text-xs text-muted-foreground">
              No codes? Contact Harmonious; two staff members must confirm your identity before resetting.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Save your recovery codes</CardTitle>
        <CardDescription>
          Each code works once if you lose your passkey or phone. They won't be shown again, store them somewhere safe.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted p-3 font-mono text-sm">
          {codes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <Button className="w-full" onClick={onDone}>
          I've saved them
        </Button>
      </CardContent>
    </Card>
  );
}

/** Logs page views (sensitive pages flagged), runs the inactivity timeout and revocation heartbeat. */
function ActivityTracker({
  send,
  onSignOut,
}: {
  send: (t: any, extra?: Record<string, unknown>) => Promise<void>;
  onSignOut: () => void;
}) {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const [warn, setWarn] = useState(false);
  const last = useRef(Date.now());

  useEffect(() => {
    if (SENSITIVE.test(pathname)) void send("sensitive_action", { path: pathname, action: "Sensitive page viewed" });
  }, [pathname, send]);

  useEffect(() => {
    const bump = () => {
      last.current = Date.now();
      setWarn(false);
    };
    const evs = ["mousemove", "keydown", "click", "scroll", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const tick = window.setInterval(() => {
      const idle = Date.now() - last.current;
      const staff = isStaffSurface(window.location.host, window.location.pathname);
      // Staff idle limit is enforced by SessionTimeoutNotice (2 hours); this gate only adds its 30-minute limit elsewhere.
      if (staff) return;
      if (idle >= IDLE_MS) {
        void send("session_timeout").finally(onSignOut);
      } else if (idle >= IDLE_MS - WARN_MS) setWarn(true);
    }, 15_000);
    const hb = window.setInterval(() => void send("heartbeat"), 5 * 60_000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(tick);
      window.clearInterval(hb);
    };
  }, [send, onSignOut]);

  if (!warn) return null;
  return (
    <div className="fixed inset-x-0 bottom-4 z-[2147483645] mx-auto w-fit rounded-md border bg-card p-4 shadow-lg">
      <p className="mb-2 text-sm">You'll be signed out in about 2 minutes for inactivity.</p>
      <Button
        size="sm"
        onClick={() => {
          last.current = Date.now();
          setWarn(false);
        }}
      >
        Stay signed in
      </Button>
    </div>
  );
}
