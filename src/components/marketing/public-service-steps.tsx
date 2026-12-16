import { Link } from "@tanstack/react-router";
import { CtaLink } from "@/components/marketing/cta-link";
import type { FaqEntry } from "@/lib/marketing/seo";

/** Public explanations only. These describe existing steps, never execute them. */
export function PublicServiceSteps({
  steps,
  faqs,
  guide,
  guideLabel,
}: {
  steps: readonly (readonly [string, string])[];
  faqs: readonly FaqEntry[];
  guide: string;
  guideLabel: string;
}) {
  return (
    <section className="mx-auto max-w-6xl px-4 py-16 sm:py-20">
      <h2 className="text-3xl leading-tight">How it works</h2>
      <ol className="mt-8 grid gap-6 md:grid-cols-3">
        {steps.map(([title, body], i) => (
          <li key={title} className="min-w-0 border-t-2 border-accent pt-4">
            <p className="text-sm font-medium text-muted-foreground">Step {i + 1}</p>
            <h3 className="mt-2 text-xl">{title}</h3>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">{body}</p>
          </li>
        ))}
      </ol>
      <div className="mt-12 max-w-3xl">
        <h2 className="text-2xl">Common questions</h2>
        <div className="mt-4 divide-y border-y">
          {faqs.map((faq) => (
            <details key={faq.question} className="py-4">
              <summary className="cursor-pointer py-2 text-base font-medium">
                {faq.question}
              </summary>
              <p className="pb-2 pt-3 text-base leading-relaxed text-muted-foreground">
                {faq.answer}
              </p>
            </details>
          ))}
        </div>
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-4">
        <CtaLink cta="schedule_demo" />
        <CtaLink cta="start_fund" variant="outline" />
        <Link
          to={guide}
          className="py-3 text-base font-medium text-primary underline underline-offset-4"
        >
          {guideLabel}
        </Link>
      </div>
    </section>
  );
}
