import { describe, expect, it } from "vitest";
import { autosaveDue, stillNeededLabels } from "./questionnaire-autosave";

const base = { done: false, locked: false, changed: true, answersKey: "b", lastSavedKey: "a", busy: false };

describe("questionnaire answers are kept as the investor goes", () => {
  it("saves changed, unsaved answers", () => expect(autosaveDue(base)).toBe(true));
  it("does not save when nothing changed since the last save", () => {
    expect(autosaveDue({ ...base, lastSavedKey: "b" })).toBe(false);
    expect(autosaveDue({ ...base, changed: false })).toBe(false);
  });
  it("never quietly changes a submitted or locked questionnaire", () => {
    expect(autosaveDue({ ...base, done: true })).toBe(false);
    expect(autosaveDue({ ...base, locked: true })).toBe(false);
  });
  it("waits while another save is running", () => expect(autosaveDue({ ...base, busy: true })).toBe(false));
  it("names the answers a page still needs", () => {
    const qs = [{ key: "a", label: "Occupation", required: true }, { key: "b", label: "Employer", required: true }, { key: "c", label: "Notes" }, { key: "d", label: "Address", required: true, satisfiedBy: "On file" }];
    expect(stillNeededLabels(qs, { a: " ", b: "Acme" })).toEqual(["Occupation"]);
  });
});
