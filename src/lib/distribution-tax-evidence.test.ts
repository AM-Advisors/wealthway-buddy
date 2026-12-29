import { describe, expect, it } from "vitest";
import { taxDocumentEvidence } from "./distribution-tax-evidence";
import type { TaxUpload } from "./tax-upload-state";

const form = {
  investment_profile_id: "profile-1",
  status: "certified",
  certified_at: "2026-12-28T20:00:00Z",
  expires_on: null,
  superseded_by: null,
};
const upload: TaxUpload = {
  id: "doc-1", onboarding_id: "onboarding-1", investment_profile_id: "profile-1", user_id: "user-1",
  doc_kind: "tax_form", review_status: "completed_outside", file_name: "signed-w9.pdf",
};

describe("distribution tax evidence", () => {
  it("counts a current certified W-9 even when the older tax-profile row is absent", () => {
    expect(taxDocumentEvidence({ profileState: "missing", profileId: "profile-1", forms: [form], completedOutside: null, today: "2026-12-29" })).toBe("clear");
  });

  it("counts an approved outside-signed copy for the exact investment", () => {
    expect(taxDocumentEvidence({ profileState: "missing", profileId: "profile-1", forms: [], completedOutside: upload, today: "2026-12-29" })).toBe("clear");
  });

  it("never uses another profile's form, a superseded form or a future certification", () => {
    for (const other of [
      { ...form, investment_profile_id: "profile-2" },
      { ...form, superseded_by: "newer-form" },
      { ...form, certified_at: "2026-12-30T00:00:00Z" },
      { ...form, status: "needs_review" },
    ]) {
      expect(taxDocumentEvidence({ profileState: "missing", profileId: "profile-1", forms: [other], completedOutside: null, today: "2026-12-29" })).toBe("missing");
    }
  });

  it("requires renewal for an expired certified form", () => {
    expect(taxDocumentEvidence({ profileState: "missing", profileId: "profile-1", forms: [{ ...form, expires_on: "2026-12-28" }], completedOutside: null, today: "2026-12-29" })).toBe("expired");
  });

  it("keeps an explicit adverse profile state and the older profile fallback", () => {
    expect(taxDocumentEvidence({ profileState: "blocked", profileId: "profile-1", forms: [], completedOutside: null, today: "2026-12-29" })).toBe("blocked");
    expect(taxDocumentEvidence({ profileState: "blocked", profileId: "profile-1", forms: [form], completedOutside: upload, today: "2026-12-29" })).toBe("blocked");
    expect(taxDocumentEvidence({ profileState: "clear", profileId: "profile-1", forms: [], completedOutside: null, today: "2026-12-29" })).toBe("clear");
  });
});
