import { useCallback, useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { recordStaffActivities } from "@/lib/staff-directory.functions";

/**
 * Records page views and clicks for every signed-in user (staff and clients) so
 * People & Access can show their full activity trail. Only labels of buttons and
 * links are kept, never typed values. Best-effort: failures are ignored.
 */
type ActivityEvent = { kind: "page" | "click"; path: string; label: string | null };

const BATCH_SIZE = 40;
const FLUSH_MS = 15_000;

export function ActivityTracker() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const logBatch = useServerFn(recordStaffActivities);
  const queue = useRef<ActivityEvent[]>([]);
  const flushRef = useRef<() => void>(() => {});
  const enqueue = useCallback((event: ActivityEvent) => {
    queue.current = [...queue.current, event].slice(-100);
    if (queue.current.length >= BATCH_SIZE) flushRef.current();
  }, []);

  useEffect(() => {
    let active = true;
    let sending = false;
    const flush = async () => {
      if (!active || sending || !queue.current.length) return;
      sending = true;
      const events = queue.current.splice(0, BATCH_SIZE);
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session) await logBatch({ data: { events } });
      } catch {
        /* Activity evidence is best-effort and never blocks the page. */
      } finally {
        sending = false;
      }
    };
    flushRef.current = () => {
      void flush();
    };
    const timer = window.setInterval(() => {
      void flush();
    }, FLUSH_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onPageHide = () => {
      void flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    const { data: auth } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") queue.current = [];
    });
    return () => {
      active = false;
      flushRef.current = () => {};
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      auth.subscription.unsubscribe();
    };
  }, [logBatch]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      enqueue({
        kind: "page",
        path: pathname.slice(0, 300),
        label: document.title.replace(/ - Harmonious.*$/, "").slice(0, 200) || null,
      });
    }, 800);
    return () => window.clearTimeout(t);
  }, [pathname, enqueue]);

  useEffect(() => {
    let last = 0;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(
        "a,button,[role=button],[role=tab],[role=menuitem],[role=option],summary",
      ) as HTMLElement | null;
      if (!el || el.closest("input,textarea,[contenteditable=true]")) return;
      const now = Date.now();
      if (now - last < 300) return;
      last = now;
      const text = (el.getAttribute("aria-label") || el.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
      if (!text) return;
      const href = el instanceof HTMLAnchorElement ? ` → ${el.getAttribute("href") ?? ""}` : "";
      enqueue({
        kind: "click",
        path: window.location.pathname.slice(0, 300),
        label: `${text}${href}`.slice(0, 200),
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [enqueue]);

  return null;
}
