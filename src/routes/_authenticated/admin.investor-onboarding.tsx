import { createFileRoute } from "@tanstack/react-router";

import { InvestorOnboardingOps } from "@/components/investor-onboarding-ops";
import { normalizeQueueView } from "@/lib/investor-onboarding-model";

export const Route = createFileRoute("/_authenticated/admin/investor-onboarding")({
  head: () => ({
    meta: [
      { title: "Investor onboarding review | Harmonious admin" },
      {
        name: "description",
        content:
          "Review outstanding investor checks and documents. Fund countersignatures and reconciled funding determine admission.",
      },
      { property: "og:title", content: "Investor onboarding review | Harmonious admin" },
      {
        property: "og:description",
        content: "Harmonious review queue for investor subscriptions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  validateSearch: (
    s: Record<string, unknown>,
  ): { onboarding?: string; view?: string; q?: string } => ({
    ...(typeof s["onboarding"] === "string" && s["onboarding"] ? { onboarding: s["onboarding"] } : {}),
    ...(typeof s["view"] === "string" && s["view"] ? { view: s["view"] } : {}),
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
  }),
  component: InvestorOnboardingPage,
});

function InvestorOnboardingPage() {
  const { onboarding, view, q } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <main className="mx-auto max-w-none px-4 py-10">
      <h1 className="text-3xl">Investor onboarding</h1>
      <p className="mb-6 mt-2 text-sm text-muted-foreground">
        See what needs Harmonious review and what each investor still needs to complete.
      </p>
      <InvestorOnboardingOps
        initialOnboardingId={onboarding ?? null}
        view={normalizeQueueView(view)}
        onViewChange={(nextView) => {
          void navigate({ to: ".", replace: true, search: (prev) => ({ ...prev, view: nextView }) });
        }}
        search={q ?? ""}
        onSearchChange={(nextSearch) => {
          void navigate({ to: ".", replace: true, search: (prev) => ({ ...prev, q: nextSearch }) });
        }}
      />
    </main>
  );
}
