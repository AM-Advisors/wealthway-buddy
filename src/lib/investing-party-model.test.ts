import { describe, expect, it } from "vitest";
import {
  companyKindFromName, coupleGap, effectiveCoupleMode, lookupEligibility, profileTypeFor, secondOwnerNeeds, startChoiceFor,
  suggestInvestingType, trustItems, trustNextQuestion, trustPath, typeForUnclearEntry, typeReview,
} from "./investing-party-model";
import { companyChecklist, pickCandidate, registryFlags, usStateCode, type RegistryView } from "./entity-check-model";

describe("who is investing", () => {
  it("never offers or produces Other entity", () => {
    expect(startChoiceFor("other_entity")).toBeNull();
    expect(profileTypeFor("company", { companyKind: "other_entity" })).toBeNull();
    expect(profileTypeFor("company", { companyKind: "llc" })).toBe("llc");
    expect(profileTypeFor("me")).toBe("individual");
    expect(profileTypeFor("trust")).toBe("trust");
  });
  it("records a couple as joint unless only one of them invests", () => {
    expect(profileTypeFor("couple", { couple: "both" })).toBe("joint");
    expect(profileTypeFor("couple", { couple: "one_acts" })).toBe("joint");
    expect(profileTypeFor("couple", { couple: "individual" })).toBe("individual");
    expect(profileTypeFor("couple")).toBeNull();
  });
});

describe("couples", () => {
  it("both of us: both verify and both sign, no consent", () => {
    expect(secondOwnerNeeds("both")).toEqual({ identityCheck: true, signs: true, consent: false, access: "full" });
    expect(coupleGap({ mode: "both", secondOwners: [{ verified: false }], consentSigned: true })).toMatch(/confirm their identity/);
    expect(coupleGap({ mode: "both", secondOwners: [{ verified: true }], consentSigned: false })).toBeNull();
  });
  it("one acts for both: the other signs a consent once, with no identity check and view access", () => {
    expect(secondOwnerNeeds("one_acts")).toEqual({ identityCheck: false, signs: false, consent: true, access: "view" });
    expect(coupleGap({ mode: "one_acts", secondOwners: [{ verified: false }], consentSigned: false })).toMatch(/sign their consent/);
    expect(coupleGap({ mode: "one_acts", secondOwners: [{ verified: false }], consentSigned: true })).toBeNull();
  });
  it("still needs the other person named", () => {
    expect(coupleGap({ mode: "one_acts", secondOwners: [], consentSigned: true })).toMatch(/Add the other person/);
  });
  it("keeps today's rule for joint records with no recorded choice", () => {
    expect(effectiveCoupleMode("joint", null)).toBe("both");
    expect(effectiveCoupleMode("joint", "one_acts")).toBe("one_acts");
    expect(effectiveCoupleMode("llc", "one_acts")).toBeNull();
  });
});

describe("trusts", () => {
  it("asks how the trust is taxed first, then whether an EIN trust is registered", () => {
    expect(trustPath(null, null)).toBe("unanswered");
    expect(trustNextQuestion("unanswered")).toMatch(/how the trust is taxed/);
    expect(trustPath("ein", null)).toBe("ein_unanswered");
    expect(trustNextQuestion("ein_unanswered")).toMatch(/registered with a state/);
    expect(trustNextQuestion(trustPath("ssn", null))).toBeNull();
    expect(trustNextQuestion(trustPath("ein", false))).toBeNull();
  });
  it("sends a trust to the registry only when it is registered with a state", () => {
    expect(lookupEligibility({ profileType: "trust", taxIdType: "ssn" }).run).toBe(false);
    expect(lookupEligibility({ profileType: "trust", taxIdType: null }).run).toBe(false);
    expect(lookupEligibility({ profileType: "trust", taxIdType: "ein", trustRegistered: null }).run).toBe(false);
    expect(lookupEligibility({ profileType: "trust", taxIdType: "ein", trustRegistered: false }).run).toBe(false);
    expect(lookupEligibility({ profileType: "trust", taxIdType: "ein", trustRegistered: true }).run).toBe(true);
  });
  it("never looks up couples, people or retirement accounts, and still looks up companies", () => {
    for (const t of ["individual", "joint", "ira", "retirement_plan"]) expect(lookupEligibility({ profileType: t }).run).toBe(false);
    for (const t of ["llc", "corporation", "partnership", "family_office", "foundation", "other_entity"]) expect(lookupEligibility({ profileType: t }).run).toBe(true);
  });
  it("asks an SSN trust for no EIN and no registration", () => {
    expect(trustItems("ssn").join(" ")).not.toMatch(/EIN|registered/);
    expect(trustItems("ein_registered").join(" ")).toMatch(/EIN/);
  });
});

describe("suggesting a type from a name", () => {
  it("reads couples, trusts, companies, retirement accounts and people", () => {
    expect(suggestInvestingType("Stacy & Vincent duCellier")).toEqual({ type: "couple", confident: true });
    expect(suggestInvestingType("Stephen Collins and Julie Collins").type).toBe("couple");
    expect(suggestInvestingType("Drs. Audrey Echt and Bradley Hammer").type).toBe("couple");
    expect(suggestInvestingType("The Hylton Family Trust").type).toBe("trust");
    expect(suggestInvestingType("Advanced facial plastic surgery center 401k plan").type).toBe("retirement");
    expect(suggestInvestingType("SANDMAN INVESTMENTS LLC").type).toBe("company");
    expect(suggestInvestingType("Barnbridge Family LP").type).toBe("company");
    expect(suggestInvestingType("Johnson and Sons Holdings LLC").type).toBe("company");
    expect(suggestInvestingType("Robert Bradfield")).toEqual({ type: "individual", confident: true });
    expect(suggestInvestingType("GKMA Group").type).toBe("company");
  });
  it("is unsure about a name that says nothing", () => {
    expect(suggestInvestingType("X9 77").confident).toBe(false);
    expect(suggestInvestingType("").confident).toBe(false);
  });
  it("types an unclear import from its name and always asks a person to confirm", () => {
    expect(typeForUnclearEntry("Stacy & Vincent duCellier")).toEqual({ profileType: "joint", needsConfirmation: true });
    expect(typeForUnclearEntry("Colonial Lane Ventures LLC")).toEqual({ profileType: "llc", needsConfirmation: true });
    expect(typeForUnclearEntry("Mezistrano Legacy Trust").profileType).toBe("trust");
    expect(typeForUnclearEntry("GKMA Group")).toEqual({ profileType: "other_entity", needsConfirmation: true });
    expect(companyKindFromName("Pebble Pass, Ltd.")).toBe("partnership");
    expect(companyKindFromName("Example Corp")).toBe("corporation");
  });
});

describe("which investors a person should confirm", () => {
  it("lists Other entity, mismatched names and trusts with an open question", () => {
    expect(typeReview({ profileType: "other_entity", legalName: "Stacy & Vincent duCellier" }).reasons.length).toBe(1);
    expect(typeReview({ profileType: "other_entity", legalName: "Stacy & Vincent duCellier" }).suggested).toBe("couple");
    expect(typeReview({ profileType: "individual", legalName: "The Jon Staenberg Trust" }).reasons[0]).toMatch(/looks like a trust/);
    expect(typeReview({ profileType: "trust", legalName: "Jon L. Stern Trust", taxIdType: null }).reasons[0]).toMatch(/how the trust is taxed/);
    expect(typeReview({ profileType: "llc", legalName: "Kylasoan, LLC" }).reasons).toEqual([]);
    expect(typeReview({ profileType: "individual", legalName: "Robert Bradfield" }).reasons).toEqual([]);
  });
  it("stops asking about the type once a person confirmed it, but keeps the trust question", () => {
    expect(typeReview({ profileType: "individual", legalName: "The Jon Staenberg Trust", typeConfirmedAt: "2026-12-29T00:00:00Z" }).reasons).toEqual([]);
    expect(typeReview({ profileType: "trust", legalName: "Jon L. Stern Trust", taxIdType: "ein", typeConfirmedAt: "2026-12-29T00:00:00Z" }).reasons[0]).toMatch(/registered with a state/);
    expect(typeReview({ profileType: "llc", legalName: "Example LLC", flagged: true }).reasons.length).toBe(1);
  });
});

const registry = (over: Partial<RegistryView> = {}): RegistryView => ({
  legalName: "Blake Example LLC", registrationNumber: "123", companyType: "LLC", registryStatus: "Active", formed: "2019-03-04", registeredAddress: "1 Way", region: "TX", country: "US",
  taxLast4: null, otherNames: null, fromRegistry: true, resolved: true, ownershipNote: null, ...over,
});
const told = { legalName: "Blake Example LLC", jurisdiction: "Texas", taxLast4: null };

describe("checking a registry record before trusting it", () => {
  it("flags a company registered in a different state than we were told", () => {
    const flags = registryFlags(told, registry({ region: "WY" }));
    expect(flags.find((f) => f.key === "state")?.needsReviewer).toBe(true);
    expect(registryFlags(told, registry()).length).toBe(0);
  });
  it("holds an inactive or dissolved company for a person, and only notes a status the registry did not give", () => {
    for (const s of ["Inactive", "Dissolved"]) expect(registryFlags(told, registry({ registryStatus: s })).some((f) => f.key === "status" && f.adverse)).toBe(true);
    for (const s of ["Unknown", null]) expect(registryFlags(told, registry({ registryStatus: s })).some((f) => f.key === "status" && !f.adverse)).toBe(true);
  });
  it("says what the registry left out", () => {
    const flags = registryFlags(told, registry({ formed: null, ownershipNote: "Owners were not requested from the registry." }));
    expect(flags.map((f) => f.key)).toEqual(["formed", "owners"]);
    expect(flags.every((f) => !f.needsReviewer)).toBe(true);
  });
  it("never pulls in a match from another state, or a partial name, without a person", () => {
    const c = { id: "a", name: "Blake Example LLC", registrationNumber: "1", status: null, type: null, address: null };
    expect(pickCandidate([{ ...c, region: "WY" }], { name: "Blake Example LLC", state: "TX" })).toBeNull();
    expect(pickCandidate([{ ...c, region: "TX" }], { name: "Blake Example LLC", state: "TX" })?.id).toBe("a");
    expect(pickCandidate([c], { name: "Blake Example LLC", state: "TX" })?.id).toBe("a");
    expect(pickCandidate([{ ...c, name: "Blake Example Inc" }], { name: "Blake Example LLC", state: "TX" })).toBeNull();
  });
  it("reads a state written with a slash", () => { expect(usStateCode("Texas / USA")).toBe("TX"); });
});

describe("company check checklist", () => {
  const base = { registry: registry(), flags: [], lookupApplies: true, lookupReason: null, taxOnFile: true, noOwnersOver25: false, ownersApply: true, screeningStatus: "approved", documentsOnFile: 1, businessStatus: "review",
    people: [{ role: "beneficial owner", signer: false, ownershipPercent: 60, identity: "approved" }, { role: "manager", signer: true, ownershipPercent: null, identity: "approved" }] };
  it("is all done except the approval when everything is in", () => {
    const lines = companyChecklist(base);
    expect(lines.filter((l) => l.state !== "done").map((l) => l.key)).toEqual(["decision"]);
    expect(lines.find((l) => l.key === "decision")?.next).toMatch(/Run company check/);
  });
  it("says who each open line waits on", () => {
    const lines = companyChecklist({ ...base, registry: null, taxOnFile: false, documentsOnFile: 0, screeningStatus: "not_started", people: [{ role: "beneficial owner", signer: false, ownershipPercent: 60, identity: "pending" }] });
    const state = (k: string) => lines.find((l) => l.key === k)?.state;
    expect(state("registry")).toBe("reviewer");
    expect(state("tax")).toBe("investor");
    expect(state("owners")).toBe("investor");
    expect(state("control")).toBe("investor");
    expect(state("screening")).toBe("reviewer");
    expect(state("documents")).toBe("investor");
  });
  it("sends a flagged registry record to a reviewer and skips the registry line for an unregistered trust", () => {
    const flags = registryFlags(told, registry({ region: "WY" }));
    expect(companyChecklist({ ...base, flags }).find((l) => l.key === "registry")?.state).toBe("reviewer");
    expect(companyChecklist({ ...base, registry: null, lookupApplies: false, lookupReason: "Not registered.", ownersApply: false }).find((l) => l.key === "registry")?.state).toBe("done");
  });
  it("accepts a statement that no one owns 25% or more", () => {
    expect(companyChecklist({ ...base, noOwnersOver25: true, people: base.people.slice(1) }).find((l) => l.key === "owners")?.state).toBe("done");
  });
});
