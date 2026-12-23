import { describe, expect, it } from "vitest";
import { extractDiditDetails } from "./didit-auto-apply.server";
import { amlStatusFromDecision } from "./didit.server";

const session = (hits: any[], status = "Approved") => ({ status, id_verifications: [{ status: "Approved" }], aml_screenings: [{ status: "Approved", total_hits: hits.length, hits }] });

describe("approved verification session applies to manual records", () => {
  it("approved session whose matches the provider ruled out gives approved screening", () => {
    expect(extractDiditDetails(session([{ caption: "Kevin G Sykes", match: false }, { caption: "Kevin Sikes", review_status: "False Positive" }])).amlStatus).toBe("approved");
  });
  it("an unresolved match does not override provider-approved screening", () => {
    const decision = session([{ caption: "Someone", match: true, review_status: "Unreviewed" }]);
    expect(extractDiditDetails(decision).amlStatus).toBe("approved");
    expect(amlStatusFromDecision(decision)).toMatchObject({ status: "approved" });
    expect(amlStatusFromDecision(decision)?.matches).toHaveLength(1);
  });
  it("provider review still holds without a possible match", () => {
    const decision = session([]);
    decision.aml_screenings[0]!.status = "In Review";
    expect(extractDiditDetails(decision).amlStatus).toBe("review");
    expect(amlStatusFromDecision(decision)?.status).toBe("review");
  });
});
