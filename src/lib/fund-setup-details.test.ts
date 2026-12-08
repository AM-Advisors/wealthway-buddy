import { describe, expect, it } from "vitest";
import { setupDetailsEditLabel } from "./fund-setup-details";

describe("setupDetailsEditLabel", () => {
  it("names the single answer the button opens", () => {
    expect(setupDetailsEditLabel(["Notes from the client"])).toBe("Edit notes from the client");
    expect(setupDetailsEditLabel(["Investment"])).toBe("Edit investment");
    expect(setupDetailsEditLabel(["Series master details"])).toBe("Edit series master details");
  });

  it("says these details when one button covers several answers", () => {
    expect(setupDetailsEditLabel(["Class name (one-class fund)", "GP commitment"])).toBe("Edit these details");
  });

  it("never offers a bare Edit", () => {
    expect(setupDetailsEditLabel([])).toBe("Edit these details");
    expect(setupDetailsEditLabel([""])).toBe("Edit these details");
  });
});
