import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { toast } from "sonner";

import { SIGN_IN_STALL_MS, isOAuthReturn, signInView, stallMessage, type SignInPending } from "@/lib/sign-in-progress";

// Read once when the page loads, before the session client tidies the address.
let arrivedFromGoogle = typeof window !== "undefined" && isOAuthReturn(window.location.hash, window.location.search);

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Loading state for a sign-in page: which button is working, whether the
 * "Signing you in…" screen replaces the form, and a way out when a step stalls.
 */
export function useSignInProgress(hasSession: boolean) {
  const [pending, setPending] = useState<SignInPending>(null);
  const [returning, setReturning] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useBrowserLayoutEffect(() => {
    if (arrivedFromGoogle) setReturning(true);
  }, []);

  // Coming back with the browser's Back button restores the page as it was left.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setPending(null);
      setStalled(false);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      setPending(null);
      toast.error(stallMessage(pending));
    }, SIGN_IN_STALL_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);

  useEffect(() => {
    if (!returning || hasSession) return;
    const timer = window.setTimeout(() => {
      arrivedFromGoogle = false;
      setReturning(false);
      toast.error(stallMessage("return"));
    }, SIGN_IN_STALL_MS);
    return () => window.clearTimeout(timer);
  }, [returning, hasSession]);

  useEffect(() => {
    if (!hasSession) {
      setStalled(false);
      return;
    }
    arrivedFromGoogle = false;
    setPending(null);
    const timer = window.setTimeout(() => setStalled(true), SIGN_IN_STALL_MS);
    return () => window.clearTimeout(timer);
  }, [hasSession, attempt]);

  const begin = useCallback((kind: Exclude<SignInPending, null>) => setPending(kind), []);
  const end = useCallback(() => setPending(null), []);
  const retry = useCallback(() => {
    setStalled(false);
    setAttempt((n) => n + 1);
  }, []);

  return { pending, begin, end, retry, attempt, view: signInView({ hasSession, returning, stalled }) };
}
