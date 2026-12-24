import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
const fund = "00000000-0000-4000-8000-000000000001";
const tx = "00000000-0000-4000-8000-000000000002";
const actor = "00000000-0000-4000-8000-000000000003";
const investor = "00000000-0000-4000-8000-000000000004";
const asset = "00000000-0000-4000-8000-000000000005";
let db: PGlite;
const save = (i: string | null, a: string | null, l: string | null, v: string | null, expected: unknown = null) => db.query("SELECT public.save_bank_line_assignment($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,$7,$8::jsonb)", [fund, tx, actor, i, a, l, v, expected == null ? null : JSON.stringify(expected)]);
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE offerings(id uuid PRIMARY KEY); CREATE TABLE bank_transactions(id uuid PRIMARY KEY,offering_id uuid,posted_on date,amount_cents bigint,name text,description text,direction text);
    CREATE TABLE investor_onboardings(id uuid PRIMARY KEY,offering_id uuid,removed_at timestamptz);
    CREATE TABLE portfolio_assets(id uuid PRIMARY KEY,offering_id uuid,asset_name text);
    CREATE TABLE fund_proposed_assets(offering_id uuid,asset_name text);
    CREATE TABLE investor_onboarding_events(id uuid DEFAULT gen_random_uuid(),event text,subject_id uuid,onboarding_id uuid);
    CREATE TABLE fund_ledger_entries(id uuid,offering_id uuid,bank_transaction_id uuid,category text,voided_at timestamptz);
    CREATE TABLE fund_transaction_tags(bank_transaction_id uuid PRIMARY KEY,offering_id uuid,onboarding_id uuid,portfolio_asset_id uuid,asset_label text,vendor_name text,tagged_by uuid,updated_at timestamptz);
    INSERT INTO offerings VALUES('${fund}'); INSERT INTO bank_transactions(id,offering_id) VALUES('${tx}','${fund}');
    INSERT INTO investor_onboardings VALUES('${investor}','${fund}',null); INSERT INTO portfolio_assets VALUES('${asset}','${fund}','Asset');`);
  await db.exec(readFileSync("drizzle/migrations/0513_atomic_bank_line_assignment.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0514_read_bank_assignment_conflicts.sql", "utf8"));
}, 30000);
afterAll(async () => { await db?.close(); });
describe("atomic bank assignment transaction", () => {
  it("reads older conflicts without changing them and scopes them to the exact fund", async () => {
    await db.query("INSERT INTO fund_transaction_tags(bank_transaction_id,offering_id,asset_label,vendor_name,tagged_by) VALUES($1,$2,'Asset','Vendor',$3)", [tx,fund,actor]);
    expect((await db.query("SELECT id,tag->>'vendor_name' AS vendor FROM read_bank_assignment_conflicts($1,null)",[fund])).rows).toEqual([{id:tx,vendor:"Vendor"}]);
    expect((await db.query("SELECT id FROM read_bank_assignment_conflicts($1,null)",[actor])).rows).toEqual([]);
    await db.query("DELETE FROM fund_transaction_tags WHERE bank_transaction_id=$1",[tx]);
  });
  it("clears vendor when an asset is chosen and records both versions", async () => {
    await save(null, null, null, "Vendor"); await save(null, asset, "Asset", null);
    expect((await db.query("SELECT onboarding_id,portfolio_asset_id,asset_label,vendor_name FROM fund_transaction_tags")).rows[0]).toEqual({ onboarding_id: null, portfolio_asset_id: asset, asset_label: "Asset", vendor_name: null });
    expect((await db.query("SELECT count(*)::int AS count FROM bank_assignment_events")).rows[0]).toEqual({ count: 2 });
  });
  it("rejects stale edits without changing either tags or history", async () => {
    await expect(save(null, null, null, "Stale", { investor: null, asset: null, label: null, vendor: "Old" })).rejects.toThrow(/line changed/);
    expect((await db.query("SELECT vendor_name FROM fund_transaction_tags")).rows[0]).toEqual({ vendor_name: null });
    expect((await db.query("SELECT count(*)::int AS count FROM bank_assignment_events")).rows[0]).toEqual({ count: 2 });
  });
  it("rejects multiple choices and an asset from another fund", async () => {
    await expect(save(investor, asset, "Asset", null)).rejects.toThrow(/Choose one/);
    await expect(save(null, actor, "Foreign", null)).rejects.toThrow(/not in this fund/);
    await expect(save(actor, null, null, null)).rejects.toThrow(/not in this fund/);
  });
  it("preserves a counted investor, rejects clearing, and never adds receipts", async () => {
    await save(investor, null, null, null);
    await db.query("INSERT INTO investor_onboarding_events(event,subject_id,onboarding_id) VALUES('bank_transaction_matched',$1,$2)", [tx, investor]);
    await expect(save(null, null, null, "Vendor")).rejects.toThrow(/already counts/);
    await expect(save(null, null, null, null)).rejects.toThrow(/already counts/);
    await save(investor, null, null, null);
    expect((await db.query("SELECT count(*)::int AS count FROM investor_onboarding_events")).rows[0]).toEqual({ count: 1 });
  });
  it("does not expose the helper or history to ordinary signed-in or public users", async () => {
    expect((await db.query("SELECT has_function_privilege('authenticated','public.save_bank_line_assignment(uuid,uuid,uuid,uuid,uuid,text,text,jsonb)','EXECUTE') AS allowed")).rows[0]).toEqual({ allowed: false });
    expect((await db.query("SELECT has_table_privilege('anon','public.bank_assignment_events','SELECT') AS allowed")).rows[0]).toEqual({ allowed: false });
  });
});
