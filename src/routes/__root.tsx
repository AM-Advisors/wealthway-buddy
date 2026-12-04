import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { isStaleBuildError, reloadOnceForStaleBuild } from "@/lib/stale-build-reload";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  redirect,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { SelfApprovalPrompt } from "@/components/self-approval-prompt";
import { ActivityTracker } from "@/components/activity-tracker";
import { SessionEvidenceTracker } from "@/components/session-evidence-tracker";
import { SessionRecorder, markCrashInReplay } from "@/components/session-recorder";
import { SessionTimeoutNotice } from "@/components/session-timeout-notice";
import { THEME_BOOT_SCRIPT } from "@/lib/theme-mode";
import { canonicalRedirect } from "@/lib/host-routing";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { RecoveryBoundary } from "@/components/recovery-boundary";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

// A missing page file after an update reloads once to pick up the new version (see stale-build-reload.ts).
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (e) => {
    if (reloadOnceForStaleBuild(new Error("Failed to fetch dynamically imported module"))) e.preventDefault();
  });
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const reloading = isStaleBuildError(error);
  useEffect(() => {
    if (reloadOnceForStaleBuild(error)) return;
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
    markCrashInReplay("crash_screen", "whole page");
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {reloading ? "Loading the latest version…" : "This page didn't load"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: ({ location }) => {
    if (typeof window === "undefined") return;
    const target = canonicalRedirect({ url: new URL(location.href, window.location.origin).href }, {
      CLIENT_APP_ORIGIN: import.meta.env["VITE_CLIENT_APP_ORIGIN"],
      OPS_APP_ORIGIN: import.meta.env["VITE_OPS_APP_ORIGIN"],
    });
    if (target) throw redirect({ href: target.location });
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Harmonious | Investor Onboarding" },
      { name: "description", content: "Harmonious investor onboarding portal." },
      { name: "author", content: "Harmonious" },
      { property: "og:title", content: "Harmonious | Investor Onboarding" },
      { property: "og:description", content: "Harmonious investor onboarding portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "google-site-verification", content: "LBGAhjfVoKAZ0mhanZLRnZtJlgxdHRczo2FgChF46xk" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,300;0,400;0,500;0,600;1,400&family=Rubik:wght@500;600;700&family=Caveat:wght@500&family=Dancing+Script:wght@500&family=Great+Vibes&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (r) => r.location.pathname });

  return (
    <QueryClientProvider client={queryClient}>
      {/* A route failure stays recoverable instead of replacing the whole application. */}
      <RecoveryBoundary label="application page" resetKey={pathname}>
        <Outlet />
      </RecoveryBoundary>
      <Toaster richColors position="top-center" />
      <SelfApprovalPrompt />
      <ActivityTracker />
      <SessionEvidenceTracker />
      <SessionRecorder />
      <SessionTimeoutNotice />
    </QueryClientProvider>
  );
}
