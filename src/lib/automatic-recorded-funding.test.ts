import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
let db: PGlite;
const migration = readFileSync('drizzle/migrations/0478_automatic_recorded_funding_status.sql', 'utf8');
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
  create function auth.uid() returns uuid language sql as $$select null::uuid$$;
  create table investor_onboardings(id uuid default gen_random_uuid(), offering_id uuid, funding_status text default 'not_funded', funded_amount_cents bigint default 0, accepted_amount_cents bigint, commitment_amount_cents bigint, requested_amount_cents bigint, removed_at timestamptz, merged_into_onboarding_id uuid, stage text default 'signature', updated_at timestamptz);
  create table investor_onboarding_events(onboarding_id uuid, offering_id uuid, event text, from_status text, to_status text, actor_user_id uuid, actor_role text, detail jsonb);
  insert into investor_onboardings(funding_status,funded_amount_cents,commitment_amount_cents,requested_amount_cents) values ('overfunded',6500000,6500000,4000000);`);
  await db.exec(migration);
});
afterAll(async () => { await db.close(); });
it('automatically corrects older recorded funding during installation, without admission or money writes', async () => {
  expect((await db.query('select funding_status,funded_amount_cents,stage from investor_onboardings')).rows[0]).toEqual({funding_status:'funded',funded_amount_cents:6500000,stage:'signature'});
  expect((await db.query('select event from investor_onboarding_events')).rows).toHaveLength(1);
});
it('automatically corrects future commitments and records exactly one event on repeat', async () => {
  await db.exec(`truncate investor_onboardings,investor_onboarding_events;
  insert into investor_onboardings(funding_status,funded_amount_cents,requested_amount_cents) values ('overfunded',6500000,4000000);
  update investor_onboardings set commitment_amount_cents=6500000;
  update investor_onboardings set commitment_amount_cents=6500000;`);
  expect((await db.query('select funding_status,funded_amount_cents,stage from investor_onboardings')).rows[0]).toEqual({funding_status:'funded',funded_amount_cents:6500000,stage:'signature'});
  expect((await db.query('select event from investor_onboarding_events')).rows).toHaveLength(1);
});
it('uses the accepted amount first and preserves partial or excess recorded funding', async () => {
  await db.exec(`truncate investor_onboardings;
  insert into investor_onboardings(funded_amount_cents,commitment_amount_cents,accepted_amount_cents) values (6500000,6500000,7000000);
  update investor_onboardings set funding_status=funding_status;`);
  expect((await db.query('select funding_status from investor_onboardings')).rows[0]).toEqual({funding_status:'partially_funded'});
  await db.exec('update investor_onboardings set accepted_amount_cents=6000000');
  expect((await db.query('select funding_status from investor_onboardings')).rows[0]).toEqual({funding_status:'overfunded'});
});
it.each(['funded','funding_exception','returned','reconciliation_pending'])('preserves protected %s status', async (status) => {
  await db.exec('truncate investor_onboardings');
  await db.query('insert into investor_onboardings(funding_status,funded_amount_cents,commitment_amount_cents) values ($1,6500000,6500000)',[status]);
  await db.exec('update investor_onboardings set funding_status=funding_status');
  expect((await db.query('select funding_status from investor_onboardings')).rows[0]).toEqual({funding_status:status});
});
it('ignores removed, merged and unrecorded-money investments', async () => {
  await db.exec(`truncate investor_onboardings;
  insert into investor_onboardings(funded_amount_cents,commitment_amount_cents,removed_at) values (6500000,6500000,now());
  insert into investor_onboardings(funded_amount_cents,commitment_amount_cents,merged_into_onboarding_id) values (6500000,6500000,gen_random_uuid());
  insert into investor_onboardings(funded_amount_cents,commitment_amount_cents) values (0,6500000);
  update investor_onboardings set funding_status=funding_status;`);
  expect((await db.query<{ funding_status: string }>('select funding_status from investor_onboardings')).rows.every(r => r['funding_status']==='not_funded')).toBe(true);
});
