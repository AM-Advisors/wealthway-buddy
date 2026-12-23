import { isEmail, managerContactCorrectionAllowed, normEmail } from "@/lib/investor-record-model";

export const QA_CONTACT_ONBOARDING_ID = "qa000000-0000-4000-8000-000000000020";
export const QA_INVESTOR_CONTACT_FNS = ["updateInvestorRecordFn"] as const;

const block = (message: string) => {
  const error = new Error(message);
  error.name = "QaBlockedError";
  return error;
};

export function createQaInvestorContact() {
  return {
    person: {
      firstName: "Alex",
      middleName: "",
      lastName: "River",
      preferredName: "Alex",
      email: "alex.river@example.com",
      phone: "+12145550100",
      citizenship: "US",
      addressLine1: "10 Fictional Way",
      addressLine2: "",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
      country: "US",
      hasAccount: false,
    } as Record<string, string | boolean | null>,
    patches: [] as Record<string, unknown>[],
  };
}
export type QaInvestorContact = ReturnType<typeof createQaInvestorContact>;

const COLUMN: Record<string, string> = {
  email: "email",
  phone: "phone",
  addressLine1: "addressLine1",
  addressLine2: "addressLine2",
  city: "city",
  region: "region",
  postalCode: "postalCode",
  country: "country",
};
const RULE_FIELD: Record<string, string> = {
  email: "email",
  phone: "phone",
  addressLine1: "address_line1",
  addressLine2: "address_line2",
  city: "city",
  region: "region",
  postalCode: "postal_code",
  country: "country",
};

export function handleQaInvestorContactCall(
  fnName: string,
  data: { onboardingId?: string; person?: Record<string, unknown> },
  state: QaInvestorContact,
) {
  if (fnName !== "updateInvestorRecordFn")
    throw block("This fictional contact action is not modeled.");
  if (data?.onboardingId !== QA_CONTACT_ONBOARDING_ID)
    throw block("Only the fictional investor contact is available.");
  let changed = 0;
  let suggested = 0;
  for (const [key, value] of Object.entries(data.person ?? {})) {
    if (value === undefined) continue;
    const field = COLUMN[key];
    const next = key === "email" ? normEmail(String(value)) : String(value ?? "");
    if (key === "email" && next && !isEmail(next)) throw new Error("Enter a valid email address.");
    if (
      !field ||
      !managerContactCorrectionAllowed({
        field: RULE_FIELD[key] ?? key,
        exclusive: true,
        hasAccount: false,
      })
    ) {
      if (String(state.person[key] ?? "") !== next) suggested++;
      continue;
    }
    if (String(state.person[key] ?? "") === next) continue;
    state.person[key] = next;
    changed++;
  }
  if (changed && data.person) state.patches.push(data.person);
  return { changed, suggested, invitationSent: null, agreementRequestOut: false };
}
