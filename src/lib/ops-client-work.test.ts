import { describe, expect, it } from "vitest";
import { approvalInView, requestInView } from "@/lib/ops-client-work";

describe("client approval views", () => {
  it("shows drafts, internal review and requested changes as needing Harmonious", () => {
    for (const status of ["DRAFT", "INTERNAL_REVIEW", "CHANGES_REQUESTED"]) expect(approvalInView(status, "actionable")).toBe(true);
  });
  it("keeps client decisions out of the Harmonious action view", () => {
    expect(approvalInView("AWAITING_APPROVAL", "actionable")).toBe(false);
    expect(approvalInView("AWAITING_APPROVAL", "waiting")).toBe(true);
  });
  it("keeps completed approvals out of the open view", () => {
    expect(approvalInView("COMPLETED", "open")).toBe(false);
    expect(approvalInView("APPROVED", "open")).toBe(false);
  });
});

describe("client request views", () => {
  it("shows submitted and active requests as needing Harmonious", () => {
    for (const status of ["DRAFT", "SUBMITTED", "IN_REVIEW", "IN_PROGRESS", "CANCELLATION_REVIEW"]) expect(requestInView(status, "actionable")).toBe(true);
  });
  it("separates requests waiting on other people", () => {
    for (const status of ["WAITING_ON_CLIENT", "WAITING_ON_INVESTOR", "WAITING_ON_THIRD_PARTY", "READY_FOR_APPROVAL"]) {
      expect(requestInView(status, "actionable")).toBe(false);
      expect(requestInView(status, "waiting")).toBe(true);
    }
  });
  it("keeps completed and cancelled requests in history", () => {
    expect(requestInView("COMPLETED", "open")).toBe(false);
    expect(requestInView("CANCELLED", "open")).toBe(false);
    expect(requestInView("COMPLETED", "all")).toBe(true);
  });
});
