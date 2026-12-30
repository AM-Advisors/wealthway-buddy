import { ManagerGuideLayout } from "@/components/help/guide-add-investor";
import board from "@/assets/guide/onboarding-distribution/board.jpg.asset.json";
import about from "@/assets/guide/onboarding-distribution/about.jpg.asset.json";
import verify from "@/assets/guide/onboarding-distribution/verify.jpg.asset.json";
import sign from "@/assets/guide/onboarding-distribution/sign.jpg.asset.json";
import fund from "@/assets/guide/onboarding-distribution/fund.jpg.asset.json";
import reminder from "@/assets/guide/onboarding-distribution/reminder.jpg.asset.json";
import finish from "@/assets/guide/onboarding-distribution/finish.jpg.asset.json";
import ready from "@/assets/guide/onboarding-distribution/ready.jpg.asset.json";
import capital from "@/assets/guide/onboarding-distribution/capital.jpg.asset.json";
import newDistribution from "@/assets/guide/onboarding-distribution/new-distribution.jpg.asset.json";
import review from "@/assets/guide/onboarding-distribution/review.jpg.asset.json";
import approve from "@/assets/guide/onboarding-distribution/approve.jpg.asset.json";
import bankDetails from "@/assets/guide/onboarding-distribution/bank-details.jpg.asset.json";
import confirmBank from "@/assets/guide/onboarding-distribution/confirm-bank.jpg.asset.json";
import final from "@/assets/guide/onboarding-distribution/final.jpg.asset.json";
import bankFile from "@/assets/guide/onboarding-distribution/bank-file.jpg.asset.json";
import recordPayment from "@/assets/guide/onboarding-distribution/record-payment.jpg.asset.json";
import history from "@/assets/guide/onboarding-distribution/history.jpg.asset.json";
import captions from "@/assets/guide/onboarding-distribution/onboarding-and-distributions-guide.en.vtt.asset.json";
import video from "@/assets/guide/onboarding-distribution/onboarding-and-distributions-guide.mp4.asset.json";
import poster from "@/assets/guide/onboarding-distribution/onboarding-distribution-poster.jpg.asset.json";
import { ONBOARDING_DISTRIBUTION_GUIDE, ONBOARDING_DISTRIBUTION_GUIDE_DOWNLOAD } from "@/lib/onboarding-distribution-guide-content";
import guides from "@/lib/shared-investor-guides.json";
import onboardingPdf from "@/assets/guide/shared-checklists/investor-onboarding.pdf.asset.json";
import distributionPdf from "@/assets/guide/shared-checklists/distribution.pdf.asset.json";
import { Button } from "@/components/ui/button";

const GUIDE_DOWNLOADS = [onboardingPdf, distributionPdf];

const SHOTS: Record<string, string> = {
  board: board.url,
  about: about.url,
  verify: verify.url,
  sign: sign.url,
  fund: fund.url,
  reminder: reminder.url,
  finish: finish.url,
  ready: ready.url,
  capital: capital.url,
  "new-distribution": newDistribution.url,
  review: review.url,
  approve: approve.url,
  "bank-details": bankDetails.url,
  "confirm-bank": confirmBank.url,
  final: final.url,
  "bank-file": bankFile.url,
  "record-payment": recordPayment.url,
  history: history.url,
};

/** What the video says, for people who cannot play it. */
const TRANSCRIPT = [
  "This guide shows every item an investor completes to come on board, and then every step of a distribution. The names and amounts are made up.",
  "Part one, onboarding. Open your fund and choose Investors. Investor progress shows the step each investor is on, and who it is waiting on.",
  "To see one investor's full list, scroll to their name and press View client perspective. There are four steps.",
  "Step one is About you. The investor creates their account, says how they are investing, and enters the amount.",
  "Step two is Verification. Each person photographs their ID and takes a selfie. A company or trust also adds its documents, owners and signers.",
  "Step three is Sign. They answer the questionnaire, sign their tax form, and sign the subscription documents.",
  "Step four is Fund. After you countersign, they can see the wire instructions. Their money counts once it is matched to them.",
  "If something is waiting on the investor, press Send reminder. They get an email about that one item.",
  "If it is waiting on you, press How to finish this. It explains what to do, what the investor sees, and what happens next.",
  "When nothing is left, the investor moves to Ready to close.",
  "Part two, the distribution. Before final approval, every investor needs three things: an approved identity check, a signed tax form, and confirmed bank details.",
  "In the menu, choose Capital. Then press Open under Distributions.",
  "Press New distribution. Give it a title, enter the cash to distribute, and choose when payments should go out. Then press Calculate distribution.",
  "Check the amount for each investor. Then press Send for review, and record the review.",
  "Now press Approve distribution. Any investor who still owes something is emailed what is missing. No money moves.",
  "You can fill in bank details for an investor. Press Enter details, scroll to Bank details for payment, enter the account, and save.",
  "Then check those details with the investor. Choose how you checked, add a short note, and press Confirm bank details.",
  "When nobody is left under Still need information, press Final approval.",
  "Press Download bank file, and make the payments at your own bank. Harmonious never sends the money.",
  "After each payment goes out, press Record payment as sent. Enter the bank's reference and the date it was sent.",
  "The investor now shows as paid. Harmonious matches the payment to the bank. View history keeps a record of every step.",
  "That's everything. The written version of these steps is in Help, so you can follow along at your own pace.",
] as const;

/** Video and written steps from onboarding through a distribution. The PDF uses the same content. */
export function OnboardingDistributionGuide() {
  return (
    <ManagerGuideLayout
      g={ONBOARDING_DISTRIBUTION_GUIDE}
      pdf={ONBOARDING_DISTRIBUTION_GUIDE_DOWNLOAD}
      shots={SHOTS}
      media={
        <div className="space-y-8">
          <section aria-labelledby="separate-guides-title" className="space-y-4 rounded-lg border border-border p-5">
            <h2 id="separate-guides-title" className="text-2xl font-semibold text-foreground">Separate guides for both audiences</h2>
            <p className="text-base leading-relaxed text-muted-foreground">Each guide labels the investor steps and the fund manager/Harmonious steps. Download a copy to share with the people completing the work.</p>
            {guides.map((guide, index) => {
              const pdf = GUIDE_DOWNLOADS[index];
              return (
                <article key={guide.title} className="space-y-3 rounded-lg border border-border p-4">
                  <h3 className="text-xl font-semibold text-foreground">{guide.title}</h3>
                  <p className="text-base leading-relaxed text-muted-foreground">{guide.intro}</p>
                  {pdf ? <Button asChild variant="outline" className="h-auto whitespace-normal text-left"><a href={pdf.url} download={pdf.original_filename}>Download {guide.title.toLowerCase()}</a></Button> : null}
                  <details className="space-y-4">
                    <summary className="cursor-pointer text-base font-medium text-foreground">Read {guide.title.toLowerCase()}</summary>
                    {guide.pages.map((page) => (
                      <section key={page.title} className="space-y-4 border-t border-border pt-4">
                        <h4 className="text-lg font-semibold text-foreground">{page.title}</h4>
                        {page.sections.map(([title, paragraphs]) => (
                          <div key={String(title)} className="space-y-2">
                            <p className="font-medium text-foreground">{title}</p>
                            {Array.isArray(paragraphs) ? paragraphs.map((paragraph) => <p key={paragraph} className="text-base leading-relaxed text-muted-foreground">{paragraph}</p>) : null}
                          </div>
                        ))}
                      </section>
                    ))}
                  </details>
                </article>
              );
            })}
          </section>
        <section aria-labelledby="guide-video-title" className="space-y-3">
          <h2 id="guide-video-title" className="text-2xl font-semibold text-foreground">Watch the steps (3 minutes 21 seconds)</h2>
          <video aria-label="Onboarding items and distributions guide" className="aspect-video w-full rounded-lg border border-border bg-primary" controls playsInline preload="none" poster={poster.url}>
            <source src={video.url} type="video/mp4" />
            <track kind="captions" src={captions.url} srcLang="en" label="English" />
            <a href={video.url}>Open the video</a>
          </video>
          <details className="rounded-lg border border-border p-4">
            <summary className="cursor-pointer text-base font-medium text-foreground">Read what the video says</summary>
            <div className="mt-3 space-y-2">{TRANSCRIPT.map((line) => <p key={line} className="text-base leading-relaxed text-muted-foreground">{line}</p>)}</div>
          </details>
        </section>
        </div>
      }
    />
  );
}
