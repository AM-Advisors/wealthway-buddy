import { PhoneConfirmationCodeButton } from "@/components/phone-confirmation-code-button";
import { ResendConfirmationButton } from "@/components/resend-confirmation-button";

/** Fictional check: the real staff button, with every server call held inside the QA sandbox. */
export function QaAccountConfirmationCheck() {
  return (
    <section aria-label="Account confirmation check" className="space-y-3">
      <p className="text-sm text-muted-foreground">Fictional unconfirmed account: Alex Example, alex.unconfirmed@example.com. No real email can be sent here.</p>
      <div className="flex flex-wrap gap-2">
        <ResendConfirmationButton userId="qa-unconfirmed-user" email="alex.unconfirmed@example.com" />
        <PhoneConfirmationCodeButton userId="qa-unconfirmed-user" email="alex.unconfirmed@example.com" />
      </div>
    </section>
  );
}
