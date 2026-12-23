import { describe, expect, it } from "vitest";
import { buildReviewDetails, extractImages, reviewReasonGroups, reviewCheckGroups } from "@/lib/kyc-review-model";

const listDecision = (): Record<string, any> => ({
  session_id: "session-list-1",
  session_number: 42,
  status: "Approved",
  id_verifications: [{
    status: "Approved",
    document_type: "Driver's License",
    document_subtype: "DRIVERS_LICENSE",
    document_number: "D1234567",
    full_name: "Casey Jordan Example",
    date_of_birth: "1980-04-05",
    expiration_date: "2032-01-01",
    issuing_state: "USA",
    issuing_state_name: "Example State",
    formatted_address: "1 Example Street, Example City, UT 84000",
    warnings: [{ short_description: "Full name mismatch with provided information" }],
  }],
  liveness_checks: [{ status: "Approved", method: "PASSIVE", score: 99.91, warnings: [] }],
  face_matches: [{ status: "Approved", score: 96.72, warnings: [] }],
  aml_screenings: [{ status: "Approved", total_hits: 0, hits: [], warnings: [] }],
});

describe("verification review details accept both provider result shapes", () => {
  it("reads ID, liveness, face match and AML results delivered as lists", () => {
    const details = buildReviewDetails(listDecision(), "2026-12-09T17:00:00.000Z");

    expect(details?.idDocument).toMatchObject({
      status: "pass",
      type: "Driver's License",
      numberLast4: "4567",
      fullName: "Casey Jordan Example",
      dateOfBirth: "1980-04-05",
      country: "Example State",
      address: "1 Example Street, Example City, UT 84000",
    });
    expect(details?.liveness).toMatchObject({ status: "pass", score: 99.91, method: "PASSIVE" });
    expect(details?.faceMatch).toMatchObject({ status: "pass", score: 96.72 });
    expect(details?.aml).toMatchObject({ status: "pass", totalHits: 0, hits: [] });
    expect(details?.warnings).toContain("Full name mismatch with provided information");
  });

  it("keeps every watchlist result when several screenings are returned", () => {
    const decision = listDecision();
    decision["aml_screenings"] = [
      { status: "Approved", total_hits: 0, hits: [], warnings: [] },
      { status: "In Review", hits: [{ id: "hit-1", caption: "Different Person", match: true }], warnings: [] },
    ];

    const details = buildReviewDetails(decision);
    expect(details?.aml?.status).toBe("review");
    expect(details?.aml?.totalHits).toBe(1);
    expect(details?.aml?.hits).toHaveLength(1);
    expect(details?.aml?.hits[0]).toMatchObject({ id: "hit-1", caption: "Different Person" });
  });

  it("still reads the original single-object shape", () => {
    const details = buildReviewDetails({
      session_id: "session-single-1",
      status: "Approved",
      id_verification: { status: "Approved", document_type: "Passport", full_name: "Jane Example" },
      liveness: { status: "Approved", score: 98 },
      face_match: { status: "Approved", score: 97 },
      aml: { status: "Approved", total_hits: 0, hits: [] },
    });

    expect(details?.idDocument).toMatchObject({ status: "pass", type: "Passport", fullName: "Jane Example" });
    expect(details?.liveness?.status).toBe("pass");
    expect(details?.faceMatch?.status).toBe("pass");
    expect(details?.aml?.status).toBe("pass");
  });

  it("finds reviewer-only images in list results without storing them in review details", () => {
    const decision = {
      ...listDecision(),
      id_verifications: [{ ...listDecision()["id_verifications"][0], front_image: "https://example.com/id-front" }],
      liveness_checks: [{ ...listDecision()["liveness_checks"][0], reference_image: "https://example.com/selfie" }],
      face_matches: [{ ...listDecision()["face_matches"][0], source_image: "https://example.com/face-id", target_image: "https://example.com/face-selfie" }],
    };

    expect(extractImages(decision).map((image) => image.label)).toEqual([
      "ID front",
      "Live selfie",
      "Face match: ID",
      "Face match: selfie",
    ]);
    expect(JSON.stringify(buildReviewDetails(decision))).not.toContain("https://example.com");
  });
});


describe("review reasons are provider check outcomes, not warning counts", () => {
  it("keeps approved AML with a match and passed email warnings out of review reasons", () => {
    const rd = buildReviewDetails({ status: "In Review", id_verification: { status: "In Review", warnings: [{ short_description: "Name mismatch", log_type: "warning" }] }, aml: { status: "Approved", total_hits: 1, hits: [{ caption: "Possible person" }], warnings: [{ short_description: "Possible match", log_type: "info" }] }, email: { status: "Approved", warnings: [{ short_description: "Breached email", log_type: "info" }] } })!;
    expect(reviewReasonGroups(rd).map((group) => group.key)).toEqual(["idDocument"]);
    expect(reviewCheckGroups(rd).find((group) => group.key === "email")?.warnings).toEqual([{ text: "Breached email", providerType: "info" }]);
    expect(rd.aml?.hits).toHaveLength(1);
  });
  it("preserves provider types without inventing one for old warnings", () => {
    const rd = buildReviewDetails({ id_verification: { status: "Declined", warnings: [{ short_description: "Unreadable", log_type: "error" }, "Legacy note"] } })!;
    expect(reviewReasonGroups(rd)[0]?.warnings).toEqual([{ text: "Unreadable", providerType: "error" }, { text: "Legacy note", providerType: null }]);
    delete rd.warningNotes;
    expect(reviewReasonGroups(rd)[0]?.warnings).toEqual([{ text: "Unreadable", providerType: null }, { text: "Legacy note", providerType: null }]);
  });
  it("reports a review check with no recorded warnings and does not invent a reason from an overall result", () => {
    expect(reviewReasonGroups(buildReviewDetails({ status: "In Review", aml: { status: "In Review", hits: [] } })!)).toMatchObject([{ key: "aml", warnings: [] }]);
    expect(reviewReasonGroups(buildReviewDetails({ status: "In Review", email: { status: "Approved", warnings: ["Warning"] } })!)).toEqual([]);
  });
  it("retains phone and all AML screening warning sources", () => {
    const rd = buildReviewDetails({ phone: { status: "Approved", warnings: [{ short_description: "Phone note", severity: "info" }] }, aml_screenings: [{ status: "Approved", warnings: ["First"] }, { status: "In Review", warnings: [{ short_description: "Second", log_type: "warning" }] }] })!;
    expect(reviewCheckGroups(rd).find((group) => group.key === "phone")?.warnings[0]?.providerType).toBe("info");
    expect(reviewReasonGroups(rd)[0]?.warnings.map((warning) => warning.text)).toEqual(["First", "Second"]);
  });
});
