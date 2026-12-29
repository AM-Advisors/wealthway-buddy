import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { InvitationLinkGate } from "@/components/invitation-link-gate";
import { OnboardMessage, OnboardShell } from "@/components/onboard-portal";
import { supabase } from "@/integrations/supabase/client";
import { claimOnboardInvitationFn } from "@/lib/investor-onboarding.functions";
import { noteInvitationOpenedFn } from "@/lib/fund-invite-activity.functions";

/**
 * The single emailed entry point: app.harmonious.co/onboard/<reference>
 * (old onboard.harmonious.co links forward here with the same path).
 * The reference is opaque and never a credential - the server binds it to the
 * signed-in person's verified email before anything is shown.
 */
export const Route = createFileRoute("/onboard/$ref")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Complete Your Investment | Harmonious" },
      { name: "description", content: "Complete verification, accreditation and fund documents for your investment." },
      { property: "og:title", content: "Complete Your Investment | Harmonious" },
      { property: "og:description", content: "Secure investor onboarding by Harmonious." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  beforeLoad: async ({ params }) => {
    // Lets the fund manager see the invitation was clicked, even before sign-in.
    void noteInvitationOpenedFn({ data: { reference: params.ref } }).catch(() => null);

  },
  component: InvitationEntry,
});

function InvitationEntry() {
  const { ref } = Route.useParams();
  return <OnboardShell><InvitationLinkGate reference={ref}><ClaimPage /></InvitationLinkGate></OnboardShell>;
}

function ClaimPage() {
  const { ref } = Route.useParams();
  const navigate = useNavigate();
  const claim = useServerFn(claimOnboardInvitationFn);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        if (live) void navigate({ to: "/auth", search: { next: `/onboard/${ref}` } as never, replace: true });
        return null;
      }
      return claim({ data: { reference: ref } });
    })
      .then((r: any) => {
        if (live && r) void navigate({ to: "/onboard/i/$onboardingId", params: { onboardingId: r.onboardingId }, replace: true });
      })
      .catch((e: any) => {
        if (live) setError(String(e?.message ?? e).replace(/^Forbidden:\s*/, ""));
      });
    return () => { live = false; };
  }, [ref, claim, navigate]);

  return (
    <>
      {error ? (
        <OnboardMessage title="We couldn't open this invitation" body={error} />
      ) : (
        <p className="text-sm text-muted-foreground">Opening your investment…</p>
      )}
    </>
  );
}
