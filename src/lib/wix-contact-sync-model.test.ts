import { describe, expect, it } from "vitest";
import { planSync, wixContact } from "./wix-contact-sync-model";

const w = (p: any) => ({ wixId: p.id, fullName: p.full ?? null, entityName: p.entity ?? null, email: p.email ?? null, details: p.details ?? {} });
const h = (p: any) => ({ onboardingId: p.id, personId: "p" + p.id, firstName: p.first ?? null, lastName: p.last ?? null, profileName: p.profile ?? null, person: p.person ?? {} });

describe("wix contact sync", () => {
  it("splits a Wix address and phone", () => {
    const c = wixContact(w({ id: "1", details: { investorsPhone: "7024989986", physicalAddress: "9332 Provence Garden Ln, Las Vegas, NV 89145, USA" } }));
    expect(c).toMatchObject({ phone: "7024989986", line1: "9332 Provence Garden Ln", city: "Las Vegas", region: "NV", postal: "89145", country: "United States" });
  });
  it("keeps short and international phones of 7+ digits, drops shorter", () => {
    expect(wixContact(w({ id: "2", details: { investorsPhone: "50-814-0588" } })).phone).toBe("508140588");
    expect(wixContact(w({ id: "3", details: { investorsPhone: "123-456" } })).phone).toBe("");
  });
  it("parses two emails and fills primary and secondary blanks", () => {
    const c = wixContact(w({ id: "two", email: "First@Example.com; second@example.com" }));
    expect(c.emails).toEqual(["first@example.com", "second@example.com"]);
    const r = planSync([h({ id: "a", first: "Taylor", last: "Example" })], [w({ id: "two", full: "Taylor Example", email: "first@example.com, second@example.com" })]);
    expect(r.rows[0]!.fills.filter((f) => f.field.includes("email")).map((f) => [f.field, f.value])).toEqual([["email", "first@example.com"], ["secondary_email", "second@example.com"]]);
  });
  it("matches an existing person through their secondary email", () => {
    const r = planSync([h({ id: "a", person: { email: "main@example.com", secondary_email: "copy@example.com" } })], [w({ id: "two", email: "new@example.com / copy@example.com" })]);
    expect(r.rows[0]!.wixId).toBe("two");
  });
  it("matches by name and fills only blanks", () => {
    const r = planSync([h({ id: "a", first: "Marwan", last: "Takieddine", person: { phone: "111" } })], [w({ id: "x", full: "Marwan Takieddine", email: "m@x.com", details: { investorsPhone: "7024989986" } })]);
    expect(r.rows[0]!.fills.map((f) => f.field)).toEqual(["email"]);
  });
  it("matches entities by entity name", () => {
    const r = planSync([h({ id: "a", profile: "Votrian, LP" })], [w({ id: "x", full: "Harrison Read", entity: "Votrian, LP", email: "h@r.com" })]);
    expect(r.rows[0]!.fills[0]).toMatchObject({ field: "email", value: "h@r.com" });
  });
  it("skips ambiguous name matches", () => {
    const r = planSync([h({ id: "a", first: "Jon", last: "Scott" })], [w({ id: "x", full: "Jon Scott" }), w({ id: "y", full: "Jon  Scott" })]);
    expect(r.rows).toHaveLength(0);
  });
});

describe("wix name fill", () => {
  it("fills an entity contact's first and last name when both are blank", () => {
    const r = planSync([h({ id: "a", profile: "Advanced Investment Corporation", person: { email: "b@x.com" } })],
      [w({ id: "x", full: "Benjamin Bassichis", entity: "Advanced Investment Corporation", email: "b@x.com", details: { firstName: "Benjamin", lastName: "Bassichis" } })]);
    expect(r.rows[0]!.fills.slice(0, 2)).toEqual([
      { field: "legal_first_name", label: "First name", value: "Benjamin" },
      { field: "legal_last_name", label: "Last name", value: "Bassichis" },
    ]);
  });
  it("never replaces a name that is already partly entered", () => {
    const r = planSync([h({ id: "a", first: "Ben", profile: "Advanced Investment Corporation" })],
      [w({ id: "x", entity: "Advanced Investment Corporation", details: { firstName: "Benjamin", lastName: "Bassichis" } })]);
    expect(r.rows[0]!.fills.some((f) => f.field.startsWith("legal_"))).toBe(false);
  });
  it("skips joint names it cannot split safely", () => {
    const r = planSync([h({ id: "a", person: { email: "v@x.com" } })], [w({ id: "x", full: "Victor/Gabriela Barrionuevo", email: "v@x.com" })]);
    expect(r.rows[0]!.fills.some((f) => f.field.startsWith("legal_"))).toBe(false);
  });
});
