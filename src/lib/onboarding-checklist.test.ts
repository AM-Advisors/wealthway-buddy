import { describe, expect, it } from "vitest";
import { checklistSteps, moneyBeforePaperwork, nextItem, onboardingChecklist, toStepStatuses } from "./onboarding-checklist";

const item = (key: string, stage: string, status: string, owner: any = "investor", required = true) =>
  ({ key, stage, label: key, status, owner, required, blocking: false, action: null, source: "", dependsOn: [], automatic: false }) as any;

describe("onboarding checklist", () => {
  const base = [
    item("investment_profile", "investment_profile", "complete"),
    item("identity_verification", "identity", "needs_investor"),
    item("aml", "identity", "needs_harmonious", "harmonious"),
    item("signature", "subscription", "not_started"),
    item("funding", "funding", "not_started"),
    item("optional_note", "subscription", "needs_investor", "investor", false),
  ];
  const list = onboardingChecklist(base);
  it("groups canonical items into Answer, Provide, Sign, Fund", () =>
    expect(checklistSteps(list).map((s) => [s.step, s.state])).toEqual([["answer", "done"], ["provide", "todo"], ["sign", "waiting"], ["fund", "waiting"]]));
  it("never lists optional items", () => expect(list.some((i) => i.key === "optional_note")).toBe(false));
  it("says who an item waits on", () => expect(list.find((i) => i.key === "aml")?.waitingOn).toBe("harmonious"));
  it("points Next at the first open investor item in step order", () => expect(nextItem(list)?.key).toBe("identity_verification"));
  it("flags money received while paperwork is still open", () =>
    expect(moneyBeforePaperwork(onboardingChecklist([...base.slice(0, 4), item("funding", "funding", "complete")]))).toBe(true));
  it("projects the same answer for back-office step columns", () =>
    expect(toStepStatuses(list).map((s) => s.state)).toEqual(["complete", "in_progress", "not_started", "not_started"]));
  it("keeps an unstarted item without an owner open and unassigned", () => {
    const funding = list.find((i) => i.key === "funding");
    expect(funding).toMatchObject({ state: "waiting", status: "not_started", waitingOn: null });
  });
});
