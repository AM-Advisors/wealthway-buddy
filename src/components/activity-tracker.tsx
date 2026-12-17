import { useCallback, useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { recordStaffActivities } from "@/lib/staff-directory.functions";
import { ActivitySessionQueue } from "./activity-session-queue";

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
  const queue = useRef(new ActivitySessionQueue<ActivityEvent>());
  const flushRef = useRef<() => void>(() => {});
  const enqueue = useCallback((event: ActivityEvent) => {
    if (queue.current.enqueue(event) >= BATCH_SIZE) flushRef.current();
  }, []);

  useEffect(() => {
    const sessionQueue = queue.current;
    let active = true;
    let sending = false;
    let authChanged = false;
    const { data: auth } = supabase.auth.onAuthStateChange((_event, session) => {
      authChanged = true;
      sessionQueue.setIdentity(session?.user.id ?? null);
    });
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active && !authChanged) sessionQueue.setIdentity(data.session?.user.id ?? null);
      })
      .catch(() => {
        /* No authenticated evidence until the session is known. */
      });
    const flush = async () => {
      if (!active || sending) return;
      const batch = sessionQueue.take(BATCH_SIZE);
      if (!batch) return;
      sending = true;
      try {
        const { data } = await supabase.auth.getSession();
        if (active && sessionQueue.isCurrent(batch, data.session?.user.id ?? null)) {
          await logBatch({ data: { events: batch.events } });
        }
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
    return () => {
      active = false;
      sessionQueue.setIdentity(null);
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
