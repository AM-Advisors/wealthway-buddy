import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Compass, X } from "lucide-react";

import { getManagerPanelSummary } from "@/lib/manager.functions";
import {
  MANAGER_TOUR_EVENT,
  MANAGER_TOUR_SEEN_KEY,
  fundIdFromPath,
  managerTourSteps,
  samePath,
  tourPath,
} from "@/lib/manager-tour";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

type Box = { top: number; left: number; width: number; height: number };

const markSeen = () => {
  try { window.localStorage.setItem(MANAGER_TOUR_SEEN_KEY, "1"); } catch { /* private browsing: the invitation simply shows again */ }
};

export function startManagerTour() {
  window.dispatchEvent(new Event(MANAGER_TOUR_EVENT));
}

function visibleTarget(name: string): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/**
 * The guided tour itself. Mounted once in the signed-in frame so it stays open
 * while it moves between the manager's pages. It only navigates and points;
 * the page underneath cannot be clicked while a step is showing.
 */
export function ManagerTour() {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [fundId, setFundId] = useState<string | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [searching, setSearching] = useState(false);
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const navigate = useNavigate();
  const nextRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState(220);

  const load = useServerFn(getManagerPanelSummary);
  const summary = useQuery({ queryKey: ["manager-panel-summary"], queryFn: () => load(), enabled: open, staleTime: 60_000 });
  const firstFund = (summary.data?.funds as { id: string }[] | undefined)?.[0]?.id ?? null;
  const tourFund = fundId ?? firstFund;
  const ready = !open || !summary.isPending;
  const steps = managerTourSteps({ hasFund: Boolean(tourFund) });
  const step = steps[Math.min(index, steps.length - 1)]!;
  const wanted = open && ready ? tourPath(step.page, tourFund) : null;
  const onPage = !wanted || samePath(pathname, wanted);

  useEffect(() => {
    const start = () => {
      setFundId(fundIdFromPath(window.location.pathname));
      setIndex(0);
      setOpen(true);
      markSeen();
    };
    window.addEventListener(MANAGER_TOUR_EVENT, start);
    return () => window.removeEventListener(MANAGER_TOUR_EVENT, start);
  }, []);

  const close = useCallback(() => { setOpen(false); setBox(null); }, []);
  const next = useCallback(() => { if (index >= steps.length - 1) close(); else setIndex(index + 1); }, [index, steps.length, close]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // Move to the page the step is about.
  useEffect(() => {
    if (wanted && !samePath(pathname, wanted)) void navigate({ to: wanted as never });
  }, [wanted, pathname, navigate]);

  // Find what the step points at; pages load their content after the address changes, so keep looking briefly.
  useEffect(() => {
    if (!open || !ready || !onPage) return;
    setBox(null);
    const name = step.target;
    if (!name) { setSearching(false); return; }
    setSearching(true);
    let tries = 0;
    let found: HTMLElement | null = null;
    const measure = () => {
      if (!found || !found.isConnected) found = visibleTarget(name);
      if (!found) return false;
      const r = found.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
      return true;
    };
    const timer = window.setInterval(() => {
      tries += 1;
      const el = visibleTarget(name);
      if (el) {
        found = el;
        el.scrollIntoView({ block: "center", inline: "center" });
        measure();
        setSearching(false);
        window.clearInterval(timer);
      } else if (tries > 30) {
        setSearching(false);
        window.clearInterval(timer);
      }
    }, 100);
    const again = () => { measure(); };
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
    };
  }, [open, ready, onPage, step.id, step.target]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, close, next, back]);

  useEffect(() => { if (open && ready) nextRef.current?.focus({ preventScroll: true }); }, [open, ready, step.id]);
  useLayoutEffect(() => { if (cardRef.current) setCardHeight(cardRef.current.offsetHeight); }, [step.id, box, open, ready]);

  if (!open) return null;

  const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const width = Math.min(380, vw - 24);
  const pad = 6;
  let style: React.CSSProperties = { width, left: (vw - width) / 2, top: Math.max(12, (vh - cardHeight) / 2) };
  if (box) {
    const left = Math.min(Math.max(12, box.left + box.width / 2 - width / 2), vw - width - 12);
    const below = box.top + box.height + pad + 12;
    const above = box.top - pad - 12 - cardHeight;
    if (below + cardHeight <= vh - 12) style = { width, left, top: below };
    else if (above >= 12) style = { width, left, top: above };
    else if (box.left + box.width + 16 + width <= vw - 12) style = { width, left: box.left + box.width + 16, top: Math.min(Math.max(12, box.top), vh - cardHeight - 12) };
  }
  const last = index >= steps.length - 1;

  return (
    <div className="fixed inset-0 z-[100]" data-testid="manager-tour">
      {/* Keeps the page underneath from being clicked while the tour is showing. */}
      <div className={box ? "absolute inset-0" : "absolute inset-0 bg-black/50"} aria-hidden onClick={(e) => e.stopPropagation()} />
      {box && (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-md ring-2 ring-accent transition-all duration-200 motion-reduce:transition-none"
          style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.5)" }}
        />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manager-tour-title"
        aria-describedby="manager-tour-body"
        className="absolute rounded-lg border bg-card p-5 text-card-foreground shadow-lg"
        style={style}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">{ready ? `Step ${index + 1} of ${steps.length}` : "Getting your tour ready…"}</p>
          <button type="button" onClick={close} aria-label="Close the tour" className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {ready && (
          <>
            <h2 id="manager-tour-title" className="mt-2 text-xl">{step.title}</h2>
            <p id="manager-tour-body" className="mt-2 text-base leading-relaxed text-muted-foreground">{step.body}</p>
            {!onPage || searching ? <p className="mt-2 text-sm text-muted-foreground">Opening this page…</p> : null}
            <div className="mt-4 flex items-center justify-between gap-2">
              <Button type="button" variant="ghost" onClick={back} disabled={index === 0}>Back</Button>
              <Button ref={nextRef} type="button" size="lg" onClick={next}>{last ? "Finish" : "Next"}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Home page invitation: a card the first time, a small button afterwards. */
export function ManagerTourInvite() {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    try { setSeen(window.localStorage.getItem(MANAGER_TOUR_SEEN_KEY) === "1"); } catch { setSeen(false); }
    const started = () => setSeen(true);
    window.addEventListener(MANAGER_TOUR_EVENT, started);
    return () => window.removeEventListener(MANAGER_TOUR_EVENT, started);
  }, []);
  if (seen) return null;
  return (
    <Card className="mb-6 border-accent">
      <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg">New here? Take a two minute tour</h2>
          <p className="mt-1 text-base text-muted-foreground">We will point out where to set up a fund, add investors, approve work and follow the money. Nothing is changed.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button type="button" variant="ghost" onClick={() => { markSeen(); setSeen(true); }}>Not now</Button>
          <Button type="button" size="lg" onClick={startManagerTour}><Compass className="mr-2 size-4" aria-hidden />Start the tour</Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Always-available way to start the tour again from the home page. */
export function ManagerTourButton() {
  return <Button type="button" variant="link" className="mt-1 h-auto p-0 text-base" onClick={startManagerTour}><Compass className="mr-2 size-4" aria-hidden />Take the tour</Button>;
}
