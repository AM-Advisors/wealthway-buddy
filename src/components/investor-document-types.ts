/** Shared labels for the manager upload selector and its saved document rows. */
export const INVESTOR_DOCUMENT_TYPES = [
  ['identification', 'Government ID'],
  ['proof_of_address', 'Proof of address'],
  ['accreditation_proof', 'Accreditation proof'],
  ['entity_formation', 'Entity formation documents'],
  ['operating_agreement', 'Operating or trust agreement'],
  ['ownership_list', 'Owner list'],
  ['tax_form', 'Signed W-9 or W-8'],
] as const;

export function investorDocumentTypeLabel(kind: string) {
  return INVESTOR_DOCUMENT_TYPES.find(([value]) => value === kind)?.[1] ?? kind.replace(/_/g, ' ');
}