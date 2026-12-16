import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CookieConsentBanner } from "@/components/cookie-consent-banner";
import { openCookieSettings } from "@/lib/cookie-consent";
import { listPublishedClassroom } from "@/lib/classroom-public.functions";
import { Logo } from "@/components/Logo";
import { DisclosureText } from "@/components/marketing/marketing-blocks";
import {
  CTAS,
  CTA_DESTINATION,
  ORGANIZATION,
  headerNav,
  visibleNav,
} from "@/lib/marketing/site-config";

const LEGAL = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/data-deletion", label: "User Data Deletion" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/kyc-aml", label: "KYC, KYB & AML Policy" },
  { href: "/cap-table-privacy", label: "CapTable Privacy Notice" },
  { href: "/cap-table-terms", label: "CapTable Terms of Service" },
];

/** Four public link groups; navigation and published Classroom visibility stay shared. */
export function SiteFooter() {
  const classroom = useQuery({
    queryKey: ["classroom-published"],
    queryFn: () => listPublishedClassroom(),
    staleTime: 300_000,
  });
  const nav = headerNav(visibleNav(undefined, !!classroom.data?.length));
  const groups = [
    { label: "Solutions", items: nav.find((g) => g.label === "Solutions")?.items ?? [] },
    { label: "Resources", items: nav.find((g) => g.label === "Resources")?.items ?? [] },
    {
      label: "Company",
      items: [
        { href: "/about", label: "About Harmonious" },
        { href: "/platform", label: "Platform overview" },
        { href: "/pricing", label: "Pricing" },
        { href: "/data-security", label: "Security" },
        { href: "/contactus", label: "Contact" },
      ],
    },
    { label: "Legal", items: LEGAL },
  ];
  return (
    <footer className="border-t bg-brand-deep-navy text-brand-white">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-col justify-between gap-6 border-b border-brand-white/20 pb-8 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <Logo variant="white" className="h-7 w-auto" />
            <p className="mt-4 max-w-md text-base text-brand-white/85">
              Fund administration, investor onboarding and ownership records, connected.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 text-sm">
            <Link
              to={CTA_DESTINATION}
              search={{ cta: "schedule_demo", intent: CTAS.schedule_demo.intent }}
              className="font-medium underline underline-offset-4"
            >
              Schedule a Demo
            </Link>
            <a
              href={`mailto:${ORGANIZATION.email}`}
              className="text-brand-white/85 underline-offset-4 hover:underline"
            >
              {ORGANIZATION.email}
            </a>
          </div>
        </div>
        <div className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map((g) => (
            <div key={g.label}>
              <h2 className="text-base font-semibold">{g.label}</h2>
              <ul className="mt-3 space-y-1 text-sm text-brand-white/85">
                {g.items.map((i) => (
                  <li key={i.href}>
                    <Link
                      to={i.href}
                      className="inline-block py-2 underline-offset-4 hover:underline"
                    >
                      {i.label}
                    </Link>
                  </li>
                ))}
                {g.label === "Legal" && (
                  <li>
                    <button
                      type="button"
                      onClick={openCookieSettings}
                      className="py-2 underline-offset-4 hover:underline"
                    >
                      Cookie settings
                    </button>
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-8 border-t border-brand-white/20 pt-6 text-sm text-brand-white/85">
          <DisclosureText className="space-y-2 leading-relaxed" />
          <p className="mt-4">
            © {new Date().getFullYear()} {ORGANIZATION.legalName}.
          </p>
        </div>
      </div>
      <CookieConsentBanner />
    </footer>
  );
}
