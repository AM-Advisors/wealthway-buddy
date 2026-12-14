/**
 * Accessibility helper: connects a visible label that has no htmlFor to the
 * first form control that follows it inside the same parent, by setting
 * aria-labelledby on that control. Controls that already have a name
 * (aria-label, aria-labelledby, or a linked <label for>) are left alone.
 */
const CONTROL = "input:not([type=hidden]), select, textarea, button[role=combobox], [role=combobox], [role=switch], [role=checkbox], [role=radiogroup], [role=slider]";

function hasName(el: Element): boolean {
  if (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return true;
  const id = el.getAttribute("id");
  if (id && el.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`)) return true;
  return !!el.closest("label");
}

export function findNearbyControl(label: Element): Element | null {
  if (label.querySelector(CONTROL)) return null; // the label wraps its control
  let node = label.nextElementSibling;
  while (node) {
    if (node.tagName === "LABEL") return null; // next field's own label
    if (node.matches(CONTROL)) return node;
    const inner = node.querySelector(CONTROL);
    if (inner) return inner;
    node = node.nextElementSibling;
  }
  return null;
}

export function linkLabelToNearbyControl(label: HTMLElement, labelId: string): (() => void) | undefined {
  const control = findNearbyControl(label);
  if (!control || hasName(control)) return;
  control.setAttribute("aria-labelledby", labelId);
  return () => {
    if (control.getAttribute("aria-labelledby") === labelId) control.removeAttribute("aria-labelledby");
  };
}
