import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, it, expect } from "vitest";

const db = new PGlite();
const check = "10000000-0000-4000-8000-000000000001";
const profile = "10000000-0000-4000-8000-000000000002";
const preparer = "10000000-0000-4000-8000-000000000003";
const reviewer = "10000000-0000-4000-8000-000000000004";
const investment = "10000000-0000-4000-8000-000000000005";
const version = "2026-11-30T00:00:00Z";

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table user_roles(user_id uuid, role text);
    create table entity_verifications(id uuid primary key, profile_id uuid, updated_at timestamptz, kyb_status text,
      entity_aml_status text, verified_at timestamptz, reviewer_id uuid, review_notes text);
    create table investment_profile_events(profile_id uuid, actor_id uuid, event text, detail jsonb);
    create table investor_onboarding_events(onboarding_id uuid, actor_user_id uuid, event text, detail jsonb);
    create table investor_onboardings(id uuid, investment_profile_id uuid, stage text);
    create table onboarding_readiness_summaries(onboarding_id uuid);
  `);
  await db.exec(readFileSync(new URL("../../drizzle/migrations/0457_entity_verification_evidence.sql", import.meta.url), "utf8"));
  await db.query("insert into user_roles values ($1,'operations'),($2,'operations')", [preparer, reviewer]);
  await db.query("insert into investor_onboardings values ($1,$2,'started')", [investment, profile]);
}, 30000);
afterAll(() => db.close());

it("keeps both the decision and its evidence intact across a failed save, a rerun and a retry", async () => {
  await db.query("insert into entity_verifications(id,profile_id,updated_at,kyb_status,entity_aml_status,preparation_actor_id) values($1,$2,$3,'review','review',$4)", [check,profile,version,preparer]);
  await db.query("insert into onboarding_readiness_summaries values($1)", [investment]);
  const decide = (actor: string, clear = true) => db.query("select * from commit_entity_review($1,$2,$3,'approve',$4,null)", [check,version,actor,clear]);
  await expect(decide(preparer)).rejects.toThrow(/different reviewer/);
  await expect(decide(reviewer, false)).rejects.toThrow(/screening/);
  await db.exec("alter table investment_profile_events add constraint simulate_audit_failure check (event <> 'entity_verification_approved')");
  await expect(decide(reviewer)).rejects.toThrow();
  expect((await db.query("select kyb_status from entity_verifications")).rows).toEqual([{kyb_status:"review"}]);
  expect((await db.query("select * from onboarding_readiness_summaries")).rows).toHaveLength(1);
  await db.exec("alter table investment_profile_events drop constraint simulate_audit_failure");
  expect((await decide(reviewer)).rows).toHaveLength(1);
  expect((await db.query("select * from onboarding_readiness_summaries")).rows).toHaveLength(0);
  await expect(decide(reviewer)).rejects.toThrow(/changed/);
  expect((await db.query("update entity_verifications set kyb_status='review' where id=$1 and updated_at=$2 returning id",[check,version])).rows).toHaveLength(0);
  expect((await db.query("select event from investment_profile_events where event='entity_verification_approved'")).rows).toHaveLength(1);
  expect((await db.query("select has_function_privilege('authenticated','commit_entity_review(uuid,timestamptz,uuid,text,boolean,text)','EXECUTE') as allowed")).rows).toEqual([{allowed:false}]);
});
