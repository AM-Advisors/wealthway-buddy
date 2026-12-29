import { describe, expect, it } from "vitest";
import {
  canReinviteRelatedParty,
  canSyncRelatedParty,
  pickUniqueVerifiedMatch,
  relatedRoleEmailText,
  samePersonIdentity,
  sessionMatchesRelatedPerson,
} from "./related-party-verification";

describe("related-party verification rules", () => {
  it("matches the same person only when email and legal name agree without conflicting DOB", () => {
    const target = { id: "p-new", email: "SydneyJRoss@gmail.com", legal_first_name: "Sydney", legal_last_name: "Ross" };
    expect(samePersonIdentity(target, { id: "p-old", email: "sydneyjross@gmail.com", legal_first_name: "Sydney", legal_last_name: "Ross", date_of_birth: "1988-04-12" })).toBe(true);
    expect(samePersonIdentity(target, { id: "p-other", email: "sydneyjross@gmail.com", legal_first_name: "Jordan", legal_last_name: "Ross" })).toBe(false);
    expect(samePersonIdentity({ ...target, date_of_birth: "1988-04-12" }, { id: "p-dob", email: "sydneyjross@gmail.com", legal_first_name: "Sydney", legal_last_name: "Ross", date_of_birth: "1990-01-01" })).toBe(false);
    expect(samePersonIdentity(target, { id: "p-diff-email", email: "other@example.com", legal_first_name: "Sydney", legal_last_name: "Ross" })).toBe(false);
  });

  it("picks a single unambiguous verified candidate and refuses conflicts or unverified rows", () => {
    const target = { id: "p-new", email: "sydneyjross@gmail.com", legal_first_name: "Sydney", legal_last_name: "Ross" };
    const approved = { id: "p-verified", email: "sydneyjross@gmail.com", legal_first_name: "Sydney", legal_last_name: "Ross", kyc_status: "approved" };
    const pending = { id: "p-pending", email: "sydneyjross@gmail.com", legal_first_name: "Sydney", legal_last_name: "Ross", kyc_status: "pending" };
    const wrongName = { id: "p-wrong", email: "sydneyjross@gmail.com", legal_first_name: "Alex", legal_last_name: "Ross", kyc_status: "approved" };

    expect(pickUniqueVerifiedMatch(target, [pending])).toEqual({ match: null, conflict: false });
    expect(pickUniqueVerifiedMatch(target, [pending, approved])).toEqual({ match: approved, conflict: false });
    expect(pickUniqueVerifiedMatch(target, [approved, { ...approved, id: "p-verified-2" }])).toEqual({ match: null, conflict: true });
    expect(pickUniqueVerifiedMatch(target, [wrongName])).toEqual({ match: null, conflict: true });
    expect(pickUniqueVerifiedMatch(target, [{ ...pending, id: "p-acct", hasApprovedAccountCheck: true }]).match?.id).toBe("p-acct");
  });

  it("verifies a provider session belongs to the related person and rejects conflicting identities", () => {
    const decision = {
      status: "Approved",
      vendor_data: "person:p-sydney",
      id_verification: { first_name: "Sydney", last_name: "Ross", date_of_birth: "1988-04-12" },
      contact_details: { email: "sydneyjross@gmail.com" },
    };
    // Exact email match with blank DOB and matching name
    expect(sessionMatchesRelatedPerson(decision, { email: "SydneyJRoss@gmail.com", legal_first_name: "Sydney", legal_last_name: "Ross" })).toBe(true);
    // Matching DOB + full legal name
    expect(sessionMatchesRelatedPerson(decision, { legal_first_name: "Sydney", legal_last_name: "Ross", date_of_birth: "1988-04-12" })).toBe(true);
    // Exact vendor_data ownership when saved fields agree
    expect(sessionMatchesRelatedPerson(decision, { id: "p-sydney", legal_first_name: "Sydney", legal_last_name: "Ross" })).toBe(true);
    // Rejects matching email when saved DOB conflicts
    expect(sessionMatchesRelatedPerson(decision, { email: "sydneyjross@gmail.com", date_of_birth: "1990-01-01" })).toBe(false);
    // Rejects matching email when saved legal name conflicts
    expect(sessionMatchesRelatedPerson(decision, { email: "sydneyjross@gmail.com", legal_first_name: "Jordan", legal_last_name: "Ross" })).toBe(false);
    // Rejects DOB-only match without matching legal name
    expect(sessionMatchesRelatedPerson(decision, { date_of_birth: "1988-04-12" })).toBe(false);
    // Rejects substring email match
    expect(sessionMatchesRelatedPerson(decision, { email: "ross@gmail.com" })).toBe(false);
    // Rejects vendor_data match if saved DOB conflicts
    expect(sessionMatchesRelatedPerson(decision, { id: "p-sydney", date_of_birth: "1975-02-02" })).toBe(false);
  });

  it("shows Sync verification result and Re-invite only when applicable", () => {
    expect(canSyncRelatedParty({ kycStatus: "not_started", amlStatus: "not_started" })).toBe(true);
    expect(canSyncRelatedParty({ kycStatus: "approved", amlStatus: "review" })).toBe(true);
    expect(canSyncRelatedParty({ kycStatus: "approved", amlStatus: "approved" })).toBe(false);

    expect(canReinviteRelatedParty({ kycStatus: "not_started", email: "sydneyjross@gmail.com" })).toBe(true);
    expect(canReinviteRelatedParty({ kycStatus: "not_started", email: "" })).toBe(false);
    expect(canReinviteRelatedParty({ kycStatus: "approved", email: "sydneyjross@gmail.com" })).toBe(false);
  });

  it("formats neutral role phrasing for verification invitations", () => {
    expect(relatedRoleEmailText("control_person")).toBe("a control person");
    expect(relatedRoleEmailText("authorized_signer")).toBe("an authorized signer");
    expect(relatedRoleEmailText("beneficial_owner")).toBe("an owner of 25% or more");
  });
});