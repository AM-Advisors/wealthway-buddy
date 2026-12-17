import { describe, expect, it } from "vitest";

import { initialsOf, stepPercent } from "./investor-display";

describe("investor display helpers", () => {
  it("takes the first and last initials", () => {
    expect(initialsOf("Rowan Avery Fablewood")).toBe("RF");
    expect(initialsOf("Fablewood Holdings, LLC")).toBe("FL");
    expect(initialsOf("Rowan")).toBe("R");
  });
  it("shows a question mark when no name is on file", () => {
    expect(initialsOf("")).toBe("?");
    expect(initialsOf(null)).toBe("?");
  });
  it("turns finished steps into a percent that never leaves 0 to 100", () => {
    expect(stepPercent(3, 4)).toBe(75);
    expect(stepPercent(0, 0)).toBe(0);
    expect(stepPercent(9, 4)).toBe(100);
  });
});
