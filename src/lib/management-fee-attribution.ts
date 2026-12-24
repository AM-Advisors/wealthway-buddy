/** A read-only association with the fund's recorded Manager / GP, never a payment instruction. */
export function managementFeeRecipient(category: string | null | undefined, manager: string | null | undefined): string | null {
  if (category !== "Management fee") return null;
  const name = manager?.trim();
  return name ? `Fund manager: ${name}` : "Fund manager: name not recorded";
}