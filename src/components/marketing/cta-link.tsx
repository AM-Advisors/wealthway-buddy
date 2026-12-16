import { appUrl } from "@/lib/app-origins";
import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { CTAS, CTA_DESTINATION, type CtaId } from "@/lib/marketing/site-config";

/**
 * Contact intents share the lead form. Start your fund uses the existing client flow.
 */
export function CtaLink({
  cta,
  variant = "default",
  size,
  className,
  label,
  onClick,
}: {
  cta: CtaId;
  variant?: "default" | "outline" | "ghost" | "secondary";
  size?: "sm" | "default" | "lg";
  className?: string;
  label?: string;
  onClick?: () => void;
}) {
  const def = CTAS[cta];
  return (
    <Button asChild variant={variant} size={size} className={className}>
      {cta === "start_fund" ? (
        <a href={appUrl("client", "/plan/start")} onClick={onClick}>
          {label ?? def.label}
        </a>
      ) : (
        <Link to={CTA_DESTINATION} search={{ cta, intent: def.intent }} onClick={onClick}>
          {label ?? def.label}
        </Link>
      )}
    </Button>
  );
}
