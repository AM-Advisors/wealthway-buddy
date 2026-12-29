import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import { invitationReferenceHash as hash } from "./invitation-email-recovery.server";
const db = new PGlite();
const fund = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
const user = "00000000-0000-4000-8000-000000000003";
const otherUser = "00000000-0000-4000-8000-000000000004";
const attempt = "00000000-0000-4000-8000-000000000005";
const old = "11111111111111111111111111111111";
const fresh = "22222222222222222222222222222222";
const newer = "33333333333333333333333333333333";
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table offerings(id uuid primary key,name text,slug text);
    create table fund_invitations(id uuid primary key,offering_id uuid,email text,role text,invite_role text,token text,status text,expires_at timestamptz,accepted_at timestamptz,accepted_by uuid,invited_by uuid);
    create table investor_onboardings(id uuid primary key,invitation_id uuid,investor_user_id uuid,removed_at timestamptz,stage text);
    insert into offerings values('${fund}','Fictional fund','fictional-fund');`);
  await db.exec(readFileSync(new URL("../../drizzle/migrations/0522_expired_investor_email_recovery.sql", import.meta.url), "utf8"));
  await db.exec(readFileSync(new URL("../../drizzle/migrations/0523_private_invitation_recovery_grants.sql", import.meta.url), "utf8"));
}, 30000);
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec("delete from invitation_email_recoveries; delete from invitation_recovery_references; delete from investor_onboardings; delete from fund_invitations;");
  await db.query("insert into fund_invitations values($1,$2,'saved@example.invalid','investor','investor',$3,'pending',now()-interval '1 second',null,null,$4)", [id,fund,old,user]);
});
async function recover(reference = old, token = fresh, exactFund: string | null = null) {
  const result = await db.query<{ result: any }>("select prepare_invitation_email_recovery($1,$2,$3,$4) as result",[hash(reference),attempt,token,exactFund]);
  return result.rows[0]?.result;
}
async function finish(sent = true) {
  return db.query("select finish_invitation_email_recovery($1,$2,$3,$4) as ok",[id,attempt,hash(fresh),sent]);
}
describe("atomic invitation recovery", () => {
  it("renews an expired pending link for 30 days without making an investor or accepting it", async () => {
    expect((await recover()).state).toBe("send");
    expect((await db.query("select token,status,accepted_at,accepted_by,round(extract(epoch from expires_at-now())/86400) as days from fund_invitations")).rows).toEqual([{token:fresh,status:"pending",accepted_at:null,accepted_by:null,days:"30"}]);
    expect((await db.query("select * from investor_onboardings")).rows).toHaveLength(0);
  });
  it("retains acceptance and the connected account", async () => {
    await db.query("update fund_invitations set status='accepted',accepted_at='2026-01-01',accepted_by=$1 where id=$2",[user,id]);
    await db.query("insert into investor_onboardings values($1,$2,$3,null,'verification')",[otherUser,id,user]);
    const r = await recover();
    expect(r.invitation.accepted_by).toBe(user);
    expect(r.invitation.status).toBe("accepted");
    expect((await db.query("select investor_user_id from investor_onboardings")).rows).toEqual([{investor_user_id:user}]);
  });
  it("does not renew an active invitation", async () => {
    await db.exec("update fund_invitations set expires_at=now()+interval '1 second'");
    expect((await recover()).state).toBe("active");
    expect((await db.query("select token from fund_invitations")).rows).toEqual([{token:old}]);
  });
  it("renews at the expiry boundary", async () => {
    await db.exec("update fund_invitations set expires_at=now()");
    expect((await recover()).state).toBe("send");
  });
  it.each(["revoked","disabled","declined","cancelled"])("does not revive %s", async (status) => {
    await db.query("update fund_invitations set status=$1",[status]);
    expect((await recover()).state).toBe("unavailable");
  });
  it("refuses a wrong fund or unknown reference", async () => {
    expect((await recover(old,fresh,"other-fund")).state).toBe("unavailable");
    expect((await recover(newer)).state).toBe("unavailable");
    expect((await recover(old,fresh,"fictional-fund")).state).toBe("send");
  });
  it("does not use an old email reference after the recipient changed", async () => {
    await db.query("update fund_invitations set email='changed@example.invalid',token=$1",[fresh]);
    expect((await recover()).state).toBe("unavailable");
  });
  it.each(["declined","cancelled","merged"])("refuses a %s investment", async (stage) => {
    await db.query("insert into investor_onboardings values($1,$2,$3,null,$4)",[otherUser,id,user,stage]);
    expect((await recover()).state).toBe("unavailable");
  });
  it("refuses removed investments and an account-binding mismatch", async () => {
    await db.query("insert into investor_onboardings values($1,$2,$3,now(),'verification')",[otherUser,id,user]);
    expect((await recover()).state).toBe("unavailable");
    await db.exec("update investor_onboardings set removed_at=null");
    await db.query("update fund_invitations set accepted_by=$1",[otherUser]);
    expect((await recover()).state).toBe("unavailable");
  });
  it("concurrent opens reserve one send and keep the same token", async () => {
    const results = await Promise.all([recover(),recover(old,newer)]);
    expect(results.map(r=>r.state)).toEqual(["send","pending"]);
    expect((await db.query("select token from fund_invitations")).rows).toEqual([{token:fresh}]);
  });
  it("recognizes the old reference after successful recovery, without sending again", async () => {
    await recover(); await finish();
    expect((await recover(old,newer)).state).toBe("sent");
    expect((await recover(fresh,newer)).state).toBe("active");
  });
  it("retries a failed delivery with the current token, rather than rotating it", async () => {
    await recover(); await finish(false);
    const r = await recover(old,newer);
    expect(r.state).toBe("send"); expect(r.invitation.token).toBe(fresh);
  });
  it("a stale completion cannot mark another attempt sent", async () => {
    await recover(); await finish(false);
    await recover(old,newer);
    expect((await db.query("select finish_invitation_email_recovery($1,$2,$3,true) as ok",[id,otherUser,hash(fresh)])).rows).toEqual([{ok:false}]);
  });
  it("keeps reference lookup and recovery private to the server service", async () => {
    expect((await db.query("select has_function_privilege('authenticated','prepare_invitation_email_recovery(text,uuid,text,text)','EXECUTE') as auth,has_function_privilege('anon','prepare_invitation_email_recovery(text,uuid,text,text)','EXECUTE') as anon")).rows).toEqual([{auth:false,anon:false}]);
    expect((await db.query("select relrowsecurity from pg_class where relname in ('invitation_recovery_references','invitation_email_recoveries')")).rows).toEqual([{relrowsecurity:true},{relrowsecurity:true}]);
    expect((await db.query("select has_table_privilege('anon','invitation_recovery_references','SELECT') as anon,has_table_privilege('authenticated','invitation_email_recoveries','SELECT') as auth")).rows).toEqual([{anon:false,auth:false}]);
    expect((await db.query("select reference_hash from invitation_recovery_references")).rows).toEqual([{reference_hash:hash(old)}]);
  });
});
