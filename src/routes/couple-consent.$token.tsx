import { createFileRoute } from "@tanstack/react-router";
import { CoupleConsentForm } from "@/components/couple-consent-form";
import { Logo } from "@/components/Logo";

export const Route = createFileRoute("/couple-consent/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign your consent | Harmonious" },
      { name: "description", content: "Sign your consent for a joint investment." },
      { property: "og:title", content: "Sign your consent | Harmonious" },
      { property: "og:description", content: "Sign your consent for a joint investment." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CoupleConsentPage,
});

function CoupleConsentPage() {
  const { token } = Route.useParams();
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-xl space-y-6 rounded-xl border bg-card p-6 sm:p-8">
        <Logo variant="navy" className="h-8 w-auto" />
        <CoupleConsentForm token={token} />
      </div>
    </main>
  );
}
