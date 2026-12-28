import { createFileRoute, redirect } from "@tanstack/react-router";

import { OnboardPortal, OnboardShell } from "@/components/onboard-portal";
import { MyPersonalInvestmentLinks } from "@/components/personal-investment-link";
import { AccountKycGate } from "@/components/account-kyc-gate";
import { ProfileStep } from "@/components/profile-step";
import { InformationConfirmationPrompt } from "@/components/my-information-confirmation";
import { supabase } from "@/integrations/supabase/client";
import { getPortalAccess } from "@/lib/portal-access.functions";

/** One investment's onboarding. Ownership is enforced on the server for every read. */
export const Route = createFileRoute("/onboard/i/$onboardingId")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Your Investment Onboarding | Harmonious" },
      { name: "description", content: "Details, verification, signing and funding for your investment." },
      { property: "og:title", content: "Your Investment Onboarding | Harmonious" },
      { property: "og:description", content: "Secure investor onboarding by Harmonious." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth", search: { next: location.pathname } as never });
    // This page sits outside the signed-in area, so it runs the same connection step itself:
    // an investment recorded under this confirmed email attaches before anything loads.
    try { await getPortalAccess(); } catch { /* the page's own server checks still decide access */ }
  },
  component: PortalPage,
});

function PortalPage() {
  const { onboardingId } = Route.useParams();
  return (
    <OnboardShell>
      <AccountKycGate onSignOut={() => supabase.auth.signOut().then(() => undefined)}>
        {/* Same "Complete your profile" step as the portal: blank phone/address are asked first. */}
        <ProfileStep showLogo={false}>
          <InformationConfirmationPrompt />
          <OnboardPortal onboardingId={onboardingId} />
          <div className="mt-6"><MyPersonalInvestmentLinks onlyOnboardingId={onboardingId} /></div>
        </ProfileStep>
      </AccountKycGate>
    </OnboardShell>
  );
}
