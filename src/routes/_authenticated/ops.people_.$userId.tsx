import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAccountSubject, getPersonActivity } from "@/lib/user-access.functions";
import { UserInsights } from "@/components/user-insights";
import { PersonKycUpdate } from "@/components/person-kyc-update";
import { PersonAccountsCard } from "@/components/person-accounts-card";
import { KycReport } from "@/components/kyc-report";
import { SidebarAccessCard } from "@/components/sidebar-access-card";
import { RefreshCw } from "lucide-react";
import { MfaResetPanel } from "@/components/mfa-reset-panel";
import { EmailCorrectionCard } from "@/components/email-correction-card";
import { PersonAccessManager } from "@/components/person-access-manager";
import { PersonAccessSummary } from "@/components/person-access-summary";
import { ResendConfirmationButton } from "@/components/resend-confirmation-button";
import { PhoneConfirmationCodeButton } from "@/components/phone-confirmation-code-button";

export const Route = createFileRoute("/_authenticated/ops/people_/$userId")({
  head: () => ({
    meta: [
      { title: "View account | Harmonious" },
      { name: "description", content: "Every sign-in, page viewed, click and access change for one user." },
      { property: "og:title", content: "View account | Harmonious" },
      { property: "og:description", content: "The full activity trail for one Harmonious user." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PersonActivityPage,
});

const when = (s: string | null) => (s ? new Date(s).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Never");
const KINDS = ["All", "Viewed", "Clicked", "Action", "Access change", "Security", "Email", "Invitation"];
const SESSION_LABELS = { unknown: "Status unknown", sign_in_recorded: "Sign-in recorded", sign_out_recorded: "Sign-out recorded", timeout_recorded: "Session timed out", revoked: "Sessions revoked" };

function PersonActivityPage() {
  const { userId } = Route.useParams();
  const navigate = useNavigate();
  const resolve = useServerFn(getAccountSubject);
  const subject = useQuery({ queryKey: ["account-subject", userId], queryFn: () => resolve({ data: { id: userId } }), retry: false, staleTime: 300_000 });
  const s = subject.data;
  // Older links and search results may carry a person record id; open that person's login account instead.
  useEffect(() => {
    if (s?.kind === "person_with_login" && s.userId !== userId) void navigate({ to: "/ops/people/$userId", params: { userId: s.userId }, replace: true });
  }, [s, userId, navigate]);
  if (subject.isLoading || s?.kind === "person_with_login") return <main className="mx-auto max-w-none px-4 py-10"><p className="text-sm text-muted-foreground">Loading…</p></main>;
  if (subject.error) return <main className="mx-auto max-w-none px-4 py-10"><p className="text-sm text-destructive">{(subject.error as Error).message}</p></main>;
  if (s?.kind === "person_without_login" || s?.kind === "unknown") return (
    <main className="mx-auto max-w-none space-y-4 px-4 py-10">
      <Link to="/ops/people-access" search={{ tab: "others" }} className="text-sm text-primary hover:underline">← People & Access</Link>
      <h1 className="text-3xl">{s.kind === "person_without_login" ? (s.name || s.email || "Person record") : "Account not found"}</h1>
      <p className="text-sm">{s.kind === "person_without_login" ? "This person hasn't created a login yet. Emails and invitation-link opens are listed below; sign-ins, pages and clicks appear here automatically once they sign in." : "No login account or person record matches this address."}</p>
      {s.kind === "person_without_login" && <EmailCorrectionCard userId={null} personId={userId} />}
      {s.kind === "person_without_login" && (
        <section className="rounded-lg border">
          <h2 className="border-b p-4 text-lg">Activity ({s.events.length})</h2>
          {!s.events.length ? <p className="p-4 text-sm text-muted-foreground">Nothing recorded yet.</p> : (
            <ul className="divide-y text-sm">{s.events.map((e) => <li key={e.id} className="flex flex-wrap justify-between gap-2 p-3"><span><Badge variant="outline" className="mr-2">{e.kind}</Badge>{e.what}</span><span className="text-xs text-muted-foreground">{when(e.when)}</span></li>)}</ul>
          )}
        </section>
      )}
    </main>
  );
  return <AccountActivity userId={userId} canManage={Boolean(s?.canManage)} />;
}

function AccountActivity({ userId, canManage }: { userId: string; canManage: boolean }) {
  const load = useServerFn(getPersonActivity);
  const [cursor, setCursor] = useState<string | undefined>();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const q = useQuery({ queryKey: ["person-activity", userId, cursor, from, to], queryFn: () => load({ data: { userId, ...(cursor ? { before: cursor } : {}), ...(from ? { from: new Date(from + "T00:00:00").toISOString() } : {}), ...(to ? { to: new Date(to + "T23:59:59.999").toISOString() } : {}) } }), retry: false, refetchInterval: 30_000, refetchOnWindowFocus: true });
  const [kind, setKind] = useState("All");
  const [search, setSearch] = useState("");
  const d = q.data;
  const events = useMemo(() => (d?.events ?? []).filter((e) => (kind === "All" || e.kind === kind) && `${e.what} ${e.path ?? ""}`.toLowerCase().includes(search.toLowerCase())), [d, kind, search]);
  return (
    <main className="mx-auto max-w-none space-y-6 px-4 py-10">
      <Link to="/ops/people-access" search={{ tab: "others" }} className="text-sm text-primary hover:underline">← People & Access</Link>
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
      {d && (<>
        <header className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">View account</p><Button variant="outline" size="icon" aria-label="Refresh account" title="Refresh account" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin motion-reduce:animate-none" : ""}`} /></Button></div>
          <h1 className="text-3xl">{d.name || d.email}</h1>
          {d.suspended && <Badge variant="destructive">Login suspended</Badge>}
          <p className="mt-1 text-sm text-muted-foreground">{d.email} · Account created {when(d.createdAt)} · Email confirmed {when(d.confirmedAt)} · Last signed in {when(d.lastSignIn)}</p>
          {canManage && d.email && !d.confirmedAt ? <div className="flex flex-wrap gap-2 pt-2"><ResendConfirmationButton userId={userId} email={d.email} /><PhoneConfirmationCodeButton userId={userId} email={d.email} /></div> : null}
          {d.lastSignInPlace && <p className="text-sm">Last sign-in from {d.lastSignInPlace.place || "an unknown location"}{d.lastSignInPlace.ip ? ` · IP ${d.lastSignInPlace.ip}` : ""}{d.lastSignInPlace.localWhen ? ` · ${d.lastSignInPlace.localWhen} their time` : ""}</p>}
          {!!d.roles.length && <div className="mt-2 flex flex-wrap gap-1">{d.roles.map((r) => <Badge key={r} variant="outline">{r.replace(/_/g, " ")}</Badge>)}</div>}
        </header>
        <section className="space-y-3 border-y py-4">
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg">Session & activity</h2><Badge variant="outline">{SESSION_LABELS[d.sessionStatus.state]}</Badge><span className="text-sm text-muted-foreground">{d.sessionStatus.at ? when(d.sessionStatus.at) : "No session evidence"}</span></div>
          <p className="text-sm">Last activity: {d.lastActivity ? `${d.lastActivity.label || d.lastActivity.path || "Recorded activity"} · ${when(d.lastActivity.created_at)}` : "Not recorded"}</p>
          <p className="text-xs text-muted-foreground">Updated {when(d.checkedAt)} · A recorded sign-out applies to that session; other devices may still be signed in. Current online presence is not confirmed. Activity times show in the person's own time zone from their IP address; addresses are approximate.</p>
        </section>
        {d.email && <MfaResetPanel email={d.email} userId={userId} />}
        <EmailCorrectionCard userId={userId} personId={null} />
        <AccountOverview d={d} />
        <PersonAccessSummary userId={userId} />
        <PersonAccessManager userId={userId} />
        {d.roles.length > 0 && <SidebarAccessCard userId={userId} />}
        <KycReport d={d} userId={userId} />
        <PersonAccountsCard userId={userId} />
        <IdentityResults checks={d.identityChecks ?? []} />
        {d.people.filter((p: any) => p.linked).map((p: any) => <PersonKycUpdate key={p.id} personId={p.id} />)}
        {d.email && <UserInsights email={d.email} />}
        <section className="rounded-lg border">
          <div className="flex flex-wrap items-center gap-2 border-b p-4">
            <h2 className="mr-auto text-lg">Activity ({events.length})</h2>
            {KINDS.map((k) => <Button key={k} size="sm" variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)}>{k}</Button>)}
            <Input className="max-w-xs" placeholder="Search activity" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Input aria-label="Activity from date" type="date" className="w-auto" value={from} onChange={e => { setFrom(e.target.value); setCursor(undefined); }} />
            <Input aria-label="Activity to date" type="date" className="w-auto" value={to} onChange={e => { setTo(e.target.value); setCursor(undefined); }} />
          </div>
          {!events.length ? <p className="p-4 text-sm text-muted-foreground">No activity matches these filters.</p> : (
            <ul className="divide-y">{events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div className="flex min-w-0 items-center gap-2"><Badge variant={e.kind === "Viewed" ? "secondary" : "outline"}>{e.kind}</Badge><span className="truncate">{e.what}</span>{e.path && e.what !== e.path && <span className="text-xs text-muted-foreground">{e.path}</span>}</div>
                <div className="text-right text-xs text-muted-foreground">
                  <p title={`Your time: ${when(e.when)}`}>{e.localWhen ? `${e.localWhen} their time` : when(e.when)}</p>
                  {(e.ip || e.place) && <p>{[e.place, e.ip ? `IP ${e.ip}` : null].filter(Boolean).join(" · ")}</p>}
                </div>
              </li>))}
            </ul>
          )}
        </section>
        <div className="flex gap-2"><Button variant="outline" disabled={!cursor} onClick={() => setCursor(undefined)}>Newest activity</Button><Button variant="outline" disabled={!d.nextCursor} onClick={() => setCursor(d.nextCursor ?? undefined)}>Older activity</Button></div>
      </>)}
    </main>
  );
}

const money = (c: number | null | undefined) => (c == null ? " · " : `$${(c / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`);
const label = (s: string | null | undefined) => (s ? s.replace(/_/g, " ") : " · ");

/** Account + person record + missing info + everything linked, in one place. Display only. */
function AccountOverview({ d }: { d: any }) {
  return (
    <section className="grid gap-4 md:grid-cols-2">
      <div className="rounded-lg border p-4">
        <h2 className="text-lg">Missing information</h2>
        {d.missing.length ? <div className="mt-2 flex flex-wrap gap-1">{d.missing.map((g: string) => <Badge key={g} variant="destructive">{g}</Badge>)}</div> : <p className="mt-2 text-sm text-muted-foreground">Nothing missing.</p>}
        {d.missing.includes("Person record not linked") && <p className="mt-2 text-xs text-muted-foreground">This sign-in isn't connected to a person record yet, so name, phone, address and KYC/AML can't be checked.{d.people.some((p: any) => !p.linked) ? " A person record with the same email exists below." : ""}</p>}
      </div>
      <div className="rounded-lg border p-4">
        <h2 className="text-lg">Person record</h2>
        {!d.people.length ? <p className="mt-2 text-sm text-muted-foreground">No person record found for this email.</p> : d.people.map((p: any) => (
          <dl key={p.id} className="mt-2 grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Name</dt><dd>{p.name || " · "} {!p.linked && <Badge variant="outline" className="ml-1">Same email, not linked</Badge>}</dd>
            <dt className="text-muted-foreground">Email</dt><dd>{p.email || " · "}</dd>
            <dt className="text-muted-foreground">Secondary email</dt><dd className="break-all">{p.secondaryEmail || " · "}</dd>
            <dt className="text-muted-foreground">Phone</dt><dd>{p.phone || " · "}</dd>
            <dt className="text-muted-foreground">Secondary phone</dt><dd>{p.secondaryPhone || " · "}</dd>
            <dt className="text-muted-foreground">Address</dt><dd>{p.address || " · "}</dd>
            <dt className="text-muted-foreground">KYC / AML</dt><dd className="capitalize">{label(p.kyc)} / {label(p.aml)}</dd>
            <dt className="text-muted-foreground">Onboarding</dt><dd className="capitalize">{label(p.state)}</dd>
          </dl>))}
      </div>
      <div className="rounded-lg border p-4">
        <h2 className="text-lg">Clients ({d.clients.length})</h2>
        <ul className="mt-2 space-y-1 text-sm">{d.clients.length ? d.clients.map((c: any) => <li key={c.id} className="flex justify-between gap-2"><Link to="/ops/clients/$clientId" params={{ clientId: c.id }} search={{} as any} className="text-primary hover:underline">{c.name}</Link><span className="capitalize text-muted-foreground">{label(c.role)}</span></li>) : <li className="text-muted-foreground">None</li>}</ul>
        <h2 className="mt-4 text-lg">Funds ({d.funds.length})</h2>
        <ul className="mt-2 space-y-1 text-sm">{d.funds.length ? d.funds.map((f: any) => <li key={f.id} className="flex justify-between gap-2"><Link to="/ops/funds/$fundId" params={{ fundId: f.id }} className="text-primary hover:underline">{f.name}</Link><span className="capitalize text-muted-foreground">{label(f.role)}</span></li>) : <li className="text-muted-foreground">None</li>}</ul>
      </div>
      <div className="rounded-lg border p-4">
        <h2 className="text-lg">Investments ({d.investments.length})</h2>
        <ul className="mt-2 space-y-1 text-sm">{d.investments.length ? d.investments.map((i: any) => <li key={i.id} className="flex flex-wrap justify-between gap-2"><Link to="/ops/funds/$fundId" params={{ fundId: i.offeringId }} className="text-primary hover:underline">{i.fund}</Link><span className="text-muted-foreground">{money(i.committed)} committed · {money(i.funded)} funded · <span className="capitalize">{label(i.status)}</span></span></li>) : <li className="text-muted-foreground">None</li>}</ul>
      </div>
    </section>
  );
}

/** Latest identity checks: document, liveness (live selfie), face match and AML. Display only. */
function IdentityResults({ checks }: { checks: any[] }) {
  const tone = (v: string | null | undefined) => (!v ? "outline" : /approv|pass|clear|verified|match/i.test(v) ? "default" : /declin|fail|reject/i.test(v) ? "destructive" : "secondary") as any;
  const cell = (v: string | null | undefined) => <Badge variant={tone(v)} className="capitalize">{v ? v.replace(/_/g, " ").toLowerCase() : "not done"}</Badge>;
  return (
    <section className="rounded-lg border p-4">
      <h2 className="text-lg">Identity check results</h2>
      {!checks.length ? <p className="mt-2 text-sm text-muted-foreground">No identity check yet. Use "Request updated check" below to email a link. They scan their ID and take a live selfie on their phone.</p> : (
        <div className="mt-2 overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Date</th><th>Check</th><th>Result</th><th>ID document</th><th>Liveness</th><th>Face match</th><th>AML</th></tr></thead>
          <tbody>{checks.map((c) => (
            <tr key={c.id} className="border-t">
              <td className="py-2">{when(c.when)}</td><td>{c.kind}</td><td>{cell(c.status)}</td>
              <td className="text-xs">{c.document || " · "}{c.expires ? <div className="text-muted-foreground">Expires {c.expires}</div> : null}</td>
              <td>{cell(c.liveness)}</td><td>{cell(c.faceMatch)}{c.faceScore != null ? <span className="ml-1 text-xs text-muted-foreground">{Math.round(Number(c.faceScore))}%</span> : null}</td><td>{c.kind === "Account verification" ? cell(c.aml) : " · "}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">"Not done" for liveness or face match means only the ID was checked. Send a new link so they can finish the live selfie.</p>
    </section>
  );
}
