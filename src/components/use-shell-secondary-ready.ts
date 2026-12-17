import { useEffect, useState } from "react";

/** Starts non-essential menu badges and bell reads after the page's first content has had a clear run. */
export function useShellSecondaryReady(delayMs = 1_200) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs]);
  return ready;
}
