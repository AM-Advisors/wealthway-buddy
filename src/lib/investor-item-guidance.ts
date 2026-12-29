/**
 * "How to finish this": one plain explanation per open investor item, shared by the fund's
 * progress board, reminders and the help pages. Pure and display-only; it grants no authority
 * and never decides whether an item is complete.
 */
export type ItemGuidance = {
  /** Short name used on lists and in reminder emails. */
  title: string;
  why: string;
  /** Who can complete it. */
  who: string;
  /** What the fund manager does, in order. */
  steps: string[];
  investorSees: string;
  after: string;
  /** Tab of the investor's record where the work is done. */
  tab: "overview" | "profile" | "readiness" | "documents" | "activity";
  /** Button wording on the fund manager's side. */
  action: string;
  /** Sentence used in the investor's reminder email. */
  investorAsk: string;
  help: string;
};

const HELP = "managing-your-investors";
const g = (v: Omit<ItemGuidance, "help"> & { help?: string }): ItemGuidance => ({ help: HELP, ...v });

export const ITEM_GUIDANCE: Record<string, ItemGuidance> = {
  account: g({
    title: "Create an account", why: "The investor needs their own sign-in before they can answer questions, sign or see funding instructions.",
    who: "The investor. You can send or renew their invitation.",
    steps: ["Check that the email on the investor's record is correct.", "Send the invitation. If an older one expired, sending again renews it.", "If the investor has no email, add it first or add a helper who can fill in their details."],
    investorSees: "An email from Harmonious with a personal link. They open it, create a sign-in with that same email and land on their investment.",
    after: "The investor's steps open on their own screen and this list shows their next step.",
    tab: "profile", action: "Open investor details", investorAsk: "Please open your personal invitation and create your sign-in so you can continue your investment.",
  }),
  investment_profile: g({
    title: "Choose how they are investing", why: "Every later step depends on whether the investor is an individual, a joint account, a company, a trust or a retirement account.",
    who: "The investor. You can enter it for them before they sign.",
    steps: ["Open the investor's details.", "Choose how they are investing and enter the legal name.", "Save. The remaining steps adjust to that choice."],
    investorSees: "A short page asking how they are investing and the legal name to use on documents.",
    after: "The identity check and the right questions open.",
    tab: "profile", action: "Open investor details", investorAsk: "Please tell us how you are investing (yourself, a company, a trust or a retirement account) so we can prepare the right documents.",
  }),
  investment_amount: g({
    title: "Investment amount", why: "The amount is written into the subscription documents and decides the class or series where the fund has more than one.",
    who: "The investor, or you before they sign.",
    steps: ["Open the investor's details.", "Enter the amount they intend to invest.", "If it is below the fund minimum, a side letter is prepared for you to approve."],
    investorSees: "One field asking how much they plan to invest.",
    after: "Documents are prepared with that amount.",
    tab: "profile", action: "Enter the amount", investorAsk: "Please enter the amount you plan to invest so your documents can be prepared.",
  }),
  beneficial_owners: g({
    title: "Owners and signers", why: "A company or trust must list who owns 25% or more, who controls it and who signs, so each person can be checked.",
    who: "The investor, or you on their behalf.",
    steps: ["Open the investor's details and go to Owners and signers.", "Add each owner of 25% or more with email, phone and percentage, the person in control, and the authorized signer.", "Each owner is emailed their own identity check. One verified signer covers a trust."],
    investorSees: "A list where they add each owner and signer. Each person added receives their own email.",
    after: "The company or trust check can finish once the listed people are verified.",
    tab: "profile", action: "Add owners and signers", investorAsk: "Please list the owners of 25% or more, the person in control and the authorized signer for your company or trust.",
  }),
  identity_verification: g({
    title: "Identity check", why: "The law requires the fund to confirm who each investor is before they sign.",
    who: "The investor completes it. You can send the link again, and a helper may run it with the investor. If it stopped in review, you or Harmonious can decide it.",
    steps: ["Send the identity check link from this list.", "If the investor started and stopped, sending again lets them continue where they left off.", "If the result is in review, open the investor, read the evidence and record your decision with a reason."],
    investorSees: "A link that asks for a photo of a driver's license or passport and a short selfie. It takes a few minutes on a phone.",
    after: "The investor can sign as soon as the check is approved.",
    tab: "readiness", action: "Open identity check", investorAsk: "Please finish your identity check. Have your driver's license or passport ready. It takes a few minutes on a phone.",
  }),
  entity_verification: g({
    title: "Company or trust check", why: "The investing company or trust must be shown to exist and to be controlled by the people listed.",
    who: "The investor uploads the paperwork. You or Harmonious decide the check. Harmonious decides it when the same company invests in more than one fund.",
    steps: ["Ask for the formation document, the operating or trust agreement, and the owners and signers list.", "You may upload them yourself on the investor's Documents tab.", "Open the check, compare the paperwork with the listed people, and record your decision with a reason."],
    investorSees: "An upload page naming the documents still needed.",
    after: "The investor can sign once the check and its people are approved.",
    tab: "readiness", action: "Open the check", investorAsk: "Please upload your company or trust paperwork: the formation document, the operating or trust agreement, and the list of owners and signers.",
  }),
  aml: g({
    title: "Screening result", why: "Each investor is screened against sanctions and watch lists. A possible match must be looked at by a person.",
    who: "You or Harmonious.",
    steps: ["Open the investor and read the screening result.", "If the match is clearly a different person, clear it and write why.", "If you are unsure, use Ask Harmonious about this."],
    investorSees: "Nothing to do. Their screen says the check is in progress.",
    after: "The investor continues to signing.",
    tab: "readiness", action: "Review the result", investorAsk: "",
  }),
  eligibility: g({
    title: "Eligibility questions", why: "The fund may only accept investors who qualify under its offering rules.",
    who: "The investor. Only they can certify their own answers.",
    steps: ["Send a reminder from this list.", "If the investor is unsure how to answer, point them to the explanation beside each question."],
    investorSees: "A short set of yes or no questions about their income, net worth or professional status.",
    after: "Accreditation proof or signing opens, depending on the fund.",
    tab: "overview", action: "Open investor", investorAsk: "Please answer the eligibility questions for your investment.",
  }),
  accreditation: g({
    title: "Accreditation proof", why: "This fund must verify that each investor is accredited, not only take their word for it.",
    who: "The investor provides proof. You or Harmonious review it.",
    steps: ["Ask for a letter from a CPA, attorney or adviser, or recent statements.", "You may upload the proof yourself on the Documents tab.", "Open the proof and approve it or ask for something else."],
    investorSees: "An upload page with the kinds of proof accepted, and an option to ask their CPA or attorney to confirm directly.",
    after: "The investor can sign.",
    tab: "documents", action: "Review the proof", investorAsk: "Please provide proof that you are an accredited investor, such as a letter from your CPA, attorney or adviser.",
  }),
  subscription_questionnaire: g({
    title: "Questionnaire", why: "The answers fill in the subscription documents. Answers already given are reused.",
    who: "The investor. Only they can certify their answers.",
    steps: ["Send a reminder from this list.", "Answers save as the investor types, so they can stop and come back.", "If a page will not continue, the page lists what is still needed."],
    investorSees: "A guided set of questions. A note confirms their answers are saved.",
    after: "Their documents are prepared for signing.",
    tab: "overview", action: "Open investor", investorAsk: "Please finish the questionnaire for your investment. Your earlier answers are saved.",
  }),
  tax_classification: g({
    title: "Tax questions", why: "The fund needs each investor's tax classification to prepare the right tax form and year-end reporting.",
    who: "The investor, or you on their behalf before signing.",
    steps: ["Send a reminder from this list.", "Or open the investor's details and enter the tax classification they gave you."],
    investorSees: "A few questions about how they are taxed (individual, company type, trust type, foreign or domestic).",
    after: "The correct tax form opens for signature.",
    tab: "profile", action: "Open tax details", investorAsk: "Please answer the short tax questions for your investment.",
  }),
  tax_documentation: g({
    title: "Tax form", why: "Every investor signs a W-9 or W-8 so distributions and year-end forms are correct. A form signed for another fund on the same account and tax ID is reused.",
    who: "The investor signs. You may upload a signed copy and approve it.",
    steps: ["Send a reminder from this list.", "Or upload the signed form on the investor's Documents tab and approve it.", "If a copy is waiting for review, open it and approve it or ask for a new one."],
    investorSees: "The tax form filled in from their answers, ready to sign.",
    after: "Withholding can be worked out and the investor is ready for distributions.",
    tab: "documents", action: "Open tax form", investorAsk: "Please sign your tax form (W-9 or W-8). It is filled in from your answers and takes a minute.",
  }),
  subscription_documents: g({
    title: "Documents being prepared", why: "Subscription documents are generated from the fund's approved templates and the investor's answers.",
    who: "Prepared automatically. You approve the fund's templates once on Documents.",
    steps: ["Open the fund's Documents and check that each template is approved.", "If a template is waiting, approve it. Documents for waiting investors are then prepared."],
    investorSees: "A note that their documents are being prepared.",
    after: "The investor is asked to sign.",
    tab: "documents", action: "Open documents", investorAsk: "",
  }),
  signature: g({
    title: "Signature", why: "The investor signs the subscription documents. The fund countersigns after.",
    who: "The investor signs first. Then the fund's signer countersigns.",
    steps: ["If it is the investor's turn, send a reminder from this list.", "If the investor has signed, open Approvals and countersign.", "A signing email can also be opened without signing in."],
    investorSees: "Their documents with the places to sign marked, and one confirmation at the end.",
    after: "Countersigning counts as the fund's approval. Funding instructions open for the investor.",
    tab: "documents", action: "Open signing", investorAsk: "Your subscription documents are ready. Please review and sign them.",
  }),
  manager_approval: g({
    title: "Your approval and countersignature", why: "The investor has signed. The fund's countersignature is the approval that lets them send money.",
    who: "The fund's signer. Never on their own investment.",
    steps: ["Open Approvals for this fund.", "Review the signed documents.", "Countersign."],
    investorSees: "A note that the fund is reviewing their signed documents.",
    after: "The investor sees the fund's approved wire instructions.",
    tab: "documents", action: "Approve and countersign", investorAsk: "",
  }),
  approved_to_fund: g({
    title: "Approval to send funds", why: "Wire instructions are shown only after the fund approves the investor to send money.",
    who: "You, or Harmonious.",
    steps: ["Open the investor.", "Check that verification is complete and documents are signed.", "Approve the investor to fund."],
    investorSees: "A note that funding instructions will appear once the fund approves.",
    after: "The investor sees the wire instructions.",
    tab: "readiness", action: "Approve to fund", investorAsk: "",
  }),
  funding: g({
    title: "Money received", why: "The investment counts once the wire is matched to this investor on Bank activity.",
    who: "The investor sends the wire. Matching the wire on Bank activity is done by Harmonious or from your Bank activity screen.",
    steps: ["If the investor has not sent money, send a reminder from this list.", "If they say it was sent, open Bank activity and look for the wire.", "If the amount differs from the commitment, a mismatch item opens for you to resolve."],
    investorSees: "The fund's wire instructions and a button to say the wire was sent.",
    after: "The investor is ready for the close.",
    tab: "overview", action: "Open funding", investorAsk: "Your documents are signed. Please send your investment using the wire instructions on your investment page.",
  }),
  close_amount: g({
    title: "Received amount differs from the commitment", why: "The amount received does not match what was signed, so the investor cannot be closed until it is explained.",
    who: "You or Harmonious.",
    steps: ["Open the investor and compare the signed, committed and received amounts.", "If more money is coming, leave it open.", "If the received amount is final, record the change with a reason. An amount amendment is sent for signature when needed."],
    investorSees: "Nothing, unless an amendment is sent for their signature.",
    after: "The investor is ready for the close.",
    tab: "overview", action: "Review the amounts", investorAsk: "",
  }),
  exceptions: g({
    title: "Blocking issue to resolve", why: "Something was recorded that stops this investor from closing, such as money received above the expected amount.",
    who: "You or Harmonious.",
    steps: ["Open the investor and read the issue.", "Fix the underlying record, or resolve the issue with a reason.", "If it needs a bank correction, use Ask Harmonious about this."],
    investorSees: "Nothing to do.",
    after: "The investor continues to the close.",
    tab: "readiness", action: "Open the issue", investorAsk: "",
  }),
  no_email: g({
    title: "No email on file", why: "Without an email the investor cannot be invited, reminded or sent documents.",
    who: "You, or a helper added to the investor.",
    steps: ["Open the investor's details and add their email. The invitation sends at once.", "Or add a helper who fills in the investor's details for them."],
    investorSees: "Nothing until an email is added.",
    after: "The invitation is sent and their steps open.",
    tab: "profile", action: "Add an email", investorAsk: "",
  }),
};

const FALLBACK: ItemGuidance = g({
  title: "Open item", why: "This step must be finished before the investor can close.", who: "See the investor's record for who it is waiting on.",
  steps: ["Open the investor.", "Read the item and its note.", "If it is unclear, use Ask Harmonious about this."],
  investorSees: "Their own next step on their investment page.", after: "The next step opens.", tab: "overview", action: "Open investor", investorAsk: "Please continue the next step of your investment.",
});

export function itemGuidance(key: string): ItemGuidance {
  return ITEM_GUIDANCE[key] ?? FALLBACK;
}
export function itemTitle(key: string, label?: string | null): string {
  return ITEM_GUIDANCE[key]?.title ?? (String(label ?? "").trim() || FALLBACK.title);
}
