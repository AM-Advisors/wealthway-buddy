import { Link } from "@tanstack/react-router";
import { BookOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ONBOARDING_DISTRIBUTION_GUIDE_SLUG } from "@/lib/onboarding-distribution-guide-content";

/** Opens the onboarding and distributions guide in the reader's own help center. */
export function OnboardingDistributionGuideLink({ ops = false }: { ops?: boolean }) {
  return (
    <Button asChild size="sm" variant="outline" className="w-fit shrink-0">
      <Link to={ops ? "/ops/help/$slug" : "/help/$slug"} params={{ slug: ONBOARDING_DISTRIBUTION_GUIDE_SLUG }}>
        <BookOpen className="h-4 w-4" aria-hidden="true" />Step-by-step guide
      </Link>
    </Button>
  );
}
