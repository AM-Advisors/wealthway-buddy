import { describe,it,expect } from "vitest";
import { amendmentProblem,amendmentText,bindAmendmentSources,validDate,investorAgreementSigningDate,type AmendmentInput } from "./subscription-date-amendment";
import { QA_DATE_SOURCES } from "./qa-sandbox/date-amendment-fixture";
const base:AmendmentInput={onboardingId:"33333333-3333-4333-8333-333333333331",approach:"per_agreement",effectiveDate:null,reason:"Correct printed dates",agreements:QA_DATE_SOURCES.map((s)=>({key:s.key,fingerprint:s.fingerprint,agreementDate:"2024-05-01",signedDate:s.signedAt,evidence:"Signature page"}))};
describe("date amendment rules",()=>{
 it("requires multiple agreements",()=>expect(amendmentProblem({...base,agreements:base.agreements.slice(0,1)})).toContain("at least two"));
 it("requires unique source agreements",()=>expect(amendmentProblem({...base,agreements:[base.agreements[0]!,base.agreements[0]!]})).toContain("only once"));
 it("requires both corrected dates for every selected agreement",()=>expect(amendmentProblem({...base,agreements:base.agreements.map((a)=>({...a,agreementDate:null}))})).toContain("both dates"));
 it("requires date evidence for each correction",()=>expect(amendmentProblem({...base,agreements:base.agreements.map((a)=>({...a,evidence:""}))})).toContain("date evidence"));
 it("rejects future signing-date corrections",()=>expect(amendmentProblem({...base,agreements:base.agreements.map((a)=>({...a,signedDate:"2027-01-01"}))},"2026-12-23")).toContain("future"));
 it("permits one effective date without overwriting original dates",()=>{const input={...base,approach:"effective_date" as const,effectiveDate:"2025-02-01"};expect(amendmentProblem(input)).toBeNull();const text=amendmentText(input,bindAmendmentSources(input,QA_DATE_SOURCES));expect(text).toContain("2024-05-29");expect(text).toContain("2025-02-06");expect(text).toContain("effective date");expect(text).toContain("only when the investor signs");});
 it("requires an effective date for that approach",()=>expect(amendmentProblem({...base,approach:"effective_date"})).toContain("valid effective date"));
 it("retains original recorded timestamps alongside corrected dates",()=>{const text=amendmentText(base,bindAmendmentSources(base,QA_DATE_SOURCES));expect(text).toContain("Original recorded signing date: 2024-05-29");expect(text).toContain("Amended recorded agreement date: 2024-05-01");expect(text).toContain("does not add commitments");});
 it("rejects changed or foreign sources",()=>expect(()=>bindAmendmentSources({...base,agreements:base.agreements.map((a)=>({...a,fingerprint:"stale"}))},QA_DATE_SOURCES)).toThrow("changed"));
 it("rejects nonexistent calendar dates without throwing",()=>{expect(validDate("2026-02-30")).toBe(false);expect(validDate("2026-99-99")).toBe(false);expect(validDate("2024-02-29")).toBe(true);});
});

describe("actual investor signing dates",()=>{
 it("never substitutes a send time for signing",()=>expect(investorAgreementSigningDate({provider:"external",signed_at:"2026-01-01"},[])).toEqual({signedEvidence:false,signedAt:null}));
 it("does not call a fund countersignature the investor's date",()=>expect(investorAgreementSigningDate({provider:"external",provider_completed_at:"2026-02-01"},[])).toEqual({signedEvidence:true,signedAt:null}));
 it("uses the recorded investor's signer date",()=>expect(investorAgreementSigningDate({provider:"external",provider_completed_at:"2026-02-01"},["2026-01-15"])).toEqual({signedEvidence:true,signedAt:"2026-01-15"}));
 it("retains native signing evidence",()=>expect(investorAgreementSigningDate({provider:"native",signed_at:"2026-01-15"},[])).toEqual({signedEvidence:true,signedAt:"2026-01-15"}));
});
