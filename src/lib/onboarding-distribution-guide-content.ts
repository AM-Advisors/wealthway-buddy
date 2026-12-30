/**
 * "Onboarding items and distributions" guide for fund managers and Harmonious. Single source for
 * the help center article and the printable PDF (scripts/onboarding-distribution-guide). Labels
 * quote the real on-screen text; keep them in step with Investor progress and Distributions.
 */
import type { AddInvestorGuide } from "@/lib/add-investor-guide-content";
import { SUPPORT_EMAIL } from "@/lib/sign-in-guide-content";

export const ONBOARDING_DISTRIBUTION_GUIDE_SLUG = "onboarding-and-distributions";

export const ONBOARDING_DISTRIBUTION_GUIDE: AddInvestorGuide = {
  eyebrow: "Fund manager guide",
  title: "Onboarding items and distributions",
  intro: "Everything an investor completes to come on board, then every step of a distribution, in order. Each step says what to press and who does it. The names and amounts in the pictures are made up.",
  where: "My Funds › your fund › Investors",
  before: [
    "Each investor's legal name, email and investment amount.",
    "For a company or trust: its documents, its tax number and the people who own, control or sign for it.",
    "For a distribution: the cash amount, and each investor's bank details if they gave them to you.",
  ],
  groups: [
    { heading: "Part 1: Items every investor completes", steps: [
      {
        title: "Open Investor progress",
        paragraphs: [
          "Select My Funds, then your fund, then Investors. Investor progress lists each investor, the step they are on and who it is waiting on.",
          "Select a count at the top, such as Needs you or Waiting on investor, to see only those people.",
        ],
        labels: ["My Funds", "Investors", "Investor progress", "Needs you", "Waiting on investor"],
        shot: "board",
      },
      {
        title: "See one investor's full list",
        paragraphs: [
          "Scroll to the investor's name and select View client perspective. It shows their four steps: About you, Verification, Sign and Fund.",
          "Select a step to see each item in it and whether it is complete.",
        ],
        labels: ["View client perspective", "About you", "Verification", "Sign", "Fund"],
      },
      {
        title: "About you: account, how they invest, amount",
        paragraphs: [
          "The investor creates their account from their invitation, chooses how they are investing (in their own name, jointly, or through a company, trust or retirement account) and enters the amount.",
          "You can enter how they are investing and the amount for them before they sign.",
        ],
        labels: ["Account", "How they are investing", "Investment amount"],
        shot: "about",
      },
      {
        title: "Verification: identity, and company or trust papers",
        paragraphs: [
          "Each person photographs a driver's license or passport and takes a short selfie. They also answer the eligibility questions. Some funds ask for proof that the investor is accredited.",
          "A company uploads its documents and lists its tax number, its owners of 25% or more, the person in control and the signer. A trust adds its trust agreement and signer, and one verified signer covers the trust.",
          "A retirement account is treated as an individual, so it needs no company check.",
        ],
        labels: ["Identity check", "Eligibility questions"],
        shot: "verify",
      },
      {
        title: "Sign: questionnaire, tax form, documents",
        paragraphs: [
          "The investor answers the questionnaire, signs their W-9 or W-8 and signs the subscription documents. Answers they already gave are reused.",
          "You can upload a signed tax form for them on the Documents tab of their record. The investor still signs their own subscription documents.",
        ],
        labels: ["Questionnaire", "Tax form", "Signature"],
        shot: "sign",
      },
      {
        title: "Fund: countersign, wire, money matched",
        paragraphs: [
          "After the investor signs, the fund's signer opens Approvals, reviews the documents and countersigns. That is the fund's approval, and the investor can then see the wire instructions.",
          "Their money counts once the wire is matched to them on Bank activity.",
        ],
        labels: ["Approvals", "Approval to send funds", "Money received"],
        shot: "fund",
      },
      {
        title: "Remind an investor",
        paragraphs: [
          "When an item is waiting on the investor, select Send reminder and confirm. They get an email about that one item and are not emailed about it again for 7 days.",
          "If they have no account yet, the button says Send invitation and sends their personal link.",
        ],
        labels: ["Send reminder", "Send invitation"],
        shot: "reminder",
      },
      {
        title: "Finish what is waiting on you",
        paragraphs: [
          "Select How to finish this. It explains why the item is needed, who can finish it, what to do, what the investor sees and what happens next.",
          "Use the button at the bottom to go straight to the place where the work is done.",
        ],
        labels: ["How to finish this", "Approve and countersign"],
        shot: "finish",
      },
      {
        title: "Check who is ready",
        paragraphs: ["When nothing is left, the investor moves to Ready to close."],
        labels: ["Ready to close"],
        shot: "ready",
      },
    ] },
    { heading: "Part 2: The distribution", steps: [
      {
        title: "Check three items for every investor",
        paragraphs: [
          "Every investor on the distribution needs an approved identity check, a signed tax form and confirmed bank details. Final approval stays blocked until all three are done for everyone.",
          "You can start the distribution before they are all done. Investors who still owe something are emailed after you approve it.",
        ],
        labels: ["Identity check", "Tax form", "Bank details for payment"],
      },
      {
        title: "Open Distributions",
        paragraphs: ["In the menu, select Capital, then Open under Distributions. If you manage more than one fund, choose the fund at the top."],
        labels: ["Capital", "Distributions", "Open"],
        shot: "capital",
      },
      {
        title: "Create the distribution",
        paragraphs: [
          "Select New distribution. Choose what is being distributed and its tax character, then enter a title and the cash to distribute.",
          "Choose when payments should go out: as each investor is ready, on set dates, or another instruction. This is a plan only, so nothing is sent automatically.",
          "Select Calculate distribution.",
        ],
        labels: ["New distribution", "Title", "Cash to distribute (USD)", "As each investor is ready", "Calculate distribution"],
        shot: "new-distribution",
      },
      {
        title: "Check the amounts and record the review",
        paragraphs: [
          "Under Investors and payments, check each investor's amount. To change one, select Enter details and give a reason. The total must still add up to the cent.",
          "Select Send for review, then Record review and email fund managers.",
        ],
        labels: ["Investors and payments", "Send for review", "Record review and email fund managers"],
        shot: "review",
      },
      {
        title: "Approve the distribution",
        paragraphs: [
          "Under Your approval is needed, select Approve distribution. This confirms the amounts. No payment is sent.",
          "Each investor who still owes something gets one email with their upcoming distribution and what is missing. Their row then shows Needs, followed by the missing items. Select Send again to repeat the email.",
        ],
        labels: ["Your approval is needed", "Approve distribution", "Information requested", "Send again"],
        shot: "approve",
      },
      {
        title: "Enter bank details, if the investor gave them to you",
        paragraphs: [
          "Select Enter details on the investor's row and scroll to Bank details for payment. Enter the name on the account, the bank, the routing number and the account number, and attach the bank's letter if you have it.",
          "Select Save bank details. The investor does not need an account for this. They can also enter their own details.",
        ],
        labels: ["Enter details", "Bank details for payment", "Save bank details"],
        shot: "bank-details",
      },
      {
        title: "Confirm the bank details",
        paragraphs: [
          "This is a separate step. Check the details with the investor, such as by calling a number already on file. Choose How you checked, write a short note under What you checked, then select Confirm bank details.",
          "Confirming is recorded with your name and does not send a payment.",
        ],
        labels: ["How you checked", "What you checked", "Confirm bank details"],
        shot: "confirm-bank",
      },
      {
        title: "Give the final approval",
        paragraphs: ["When Still need information shows 0, select Final approval. If something is missing, a message names the investor and the item."],
        labels: ["Still need information", "Final approval"],
        shot: "final",
      },
      {
        title: "Download the bank file and pay at your bank",
        paragraphs: [
          "Select Download bank file. It holds the payment instructions for each investor, so keep it private.",
          "Make the payments at the fund's own bank. Harmonious never sends the money.",
        ],
        labels: ["Download bank file"],
        shot: "bank-file",
      },
      {
        title: "Record each payment",
        paragraphs: ["After a payment goes out, select Record payment as sent on that investor's row. Enter the bank's reference, then the date it was sent."],
        labels: ["Record payment as sent"],
        shot: "record-payment",
      },
      {
        title: "Follow it to the end",
        paragraphs: [
          "The investor now counts under Paid. Harmonious matches the payment to the bank and posts it to the fund's books.",
          "Select View history to see every step, who did it and when.",
        ],
        labels: ["Paid", "Awaiting bank confirmation", "View history"],
        shot: "history",
      },
    ] },
  ],
  cards: { heading: "Who finishes what", intro: "Use this as a checklist. Fund managers and Harmonious see the same steps.", items: [
    { title: "Only the investor", body: "Creates their own account, takes their selfie, certifies their questionnaire answers and signs their documents.", labels: ["Account", "Identity check", "Questionnaire", "Signature"] },
    { title: "The investor, or you for them", body: "How they are investing, the amount, owners and signers, company or trust documents, a signed tax form, and bank details for payment.", labels: ["Fill in for investor", "Enter details"] },
    { title: "You, as fund manager", body: "Countersign, review anything flagged, approve the distribution, confirm bank details, give final approval, pay at the bank and record each payment. The fund's recorded signer countersigns.", labels: ["Approvals", "Approve distribution", "Final approval", "Record payment as sent"] },
    { title: "Harmonious", body: "Can help with the reviews and approvals above, and matches payments to the bank and posts them to the books.", labels: ["Ask Harmonious about this"] },
  ] },
  questions: [
    { q: "Final approval is blocked", a: ["Read the message. It names each investor and what is missing: the identity check, the tax form or confirmed bank details. It also stops if the amounts do not add up.", "If it says capital activity was recorded after the amounts were calculated, contact Harmonious before you approve."] },
    { q: "An investor still shows under Still need information", a: ["Look at Needs on their row. Select Send again to email them, or Enter details if they gave the information to you."] },
    { q: "I saved bank details but the row says Wire waiting for verification", a: ["Saving and confirming are separate steps. Open Enter details again, check the details with the investor and select Confirm bank details.", "New details that replace confirmed ones can have a short waiting period before they are used."] },
    { q: "Can I do every approval myself?", a: ["Yes, if you manage the fund and have approval rights. Each approval is its own step and is recorded with your name.", "You cannot confirm bank details or record a payment for your own investment. Another manager or Harmonious does that."] },
    { q: "I changed an amount after approving", a: ["The earlier approval is set aside and the fund's managers are emailed to approve the corrected amounts."] },
    { q: "Does Harmonious handle tax withholding?", a: ["No. Any withholding is the fund's responsibility. The distribution shows Client handles withholding."] },
  ],
  help: [
    `Email ${SUPPORT_EMAIL}, or use Messages in your portal to contact Harmonious.`,
    "On Investor progress, select How to finish this and then Ask Harmonious about this to send a request tied to that investor.",
  ],
};

export const ONBOARDING_DISTRIBUTION_GUIDE_DOWNLOAD = {
  href: "/downloads/Harmonious-Onboarding-and-Distributions-Guide.pdf",
  filename: "Harmonious-Onboarding-and-Distributions-Guide.pdf",
};
