// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { linkLabelToNearbyControl } from "./label-link";

function setup(html: string) {
  document.body.innerHTML = html;
  return document.querySelector("label") as HTMLElement;
}

describe("linkLabelToNearbyControl", () => {
  it("names the field that follows an unlinked label", () => {
    const label = setup(`<div><label id="l1">Investing as</label><button role="combobox"></button></div>`);
    linkLabelToNearbyControl(label, "l1");
    expect(document.querySelector("button")!.getAttribute("aria-labelledby")).toBe("l1");
  });
  it("leaves a field that already has a name", () => {
    const label = setup(`<div><label id="l1">Amount</label><input aria-label="Investment amount" /></div>`);
    linkLabelToNearbyControl(label, "l1");
    expect(document.querySelector("input")!.hasAttribute("aria-labelledby")).toBe(false);
  });
  it("never reaches past the next field's own label", () => {
    const label = setup(`<div><label id="l1">First</label><label>Second</label><input /></div>`);
    linkLabelToNearbyControl(label, "l1");
    expect(document.querySelector("input")!.hasAttribute("aria-labelledby")).toBe(false);
  });
});
