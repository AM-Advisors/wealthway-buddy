import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { otherMethodsText } from "@/lib/bank-method-text";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link } from "@tanstack/react-router";
import { myDistributionInfoRequestsFn } from "@/lib/distribution-info-request.functions";
import { MyInformationConfirmation } from "@/components/my-information-confirmation";
import {
  choosePayoutDateFn,
  investorConfirmDistributionFn,
  myDistributionsFn,
  myPaymentInstructionsFn,
  payoutInstructionDocumentUrlFn,
  requestPaymentInstructionFn,
} from "@/lib/distributions.functions";
import { fileToBase64 } from "@/components/fund-tabs/shared";

const money = (cents: number | null | undefined) =>
  typeof cents === "number"
    ? (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "-";

const STATUS_LABEL: Record<string, string> = {
  not_started: "Being prepared",
  ready: "Approved, awaiting payment",
  sent: "Sent",
  submitted: "Sent",
  confirmed: "Confirmed by the bank",
  paid: "Paid",
  returned: "Returned",
  failed: "Failed",
  reversed: "Reversed",
};

/** An investor's own distributions, kept separate for each investment profile. */
export function InvestorDistributions() {
  const queryClient = useQueryClient();
  const load = useServerFn(myDistributionsFn);
  const confirm = useServerFn(investorConfirmDistributionFn);

  const { data, isLoading, error } = useQuery({
    queryKey: ["my-distributions"],
    queryFn: () => load({ data: {} }),
    retry: false,
  });

  const confirmM = useMutation({
    mutationFn: (v: { lineId: string; shareDestination?: string | null }) => confirm({ data: v }),
    onSuccess: () => {
      toast.success("Thank you, your confirmation has been recorded.");
      queryClient.invalidateQueries({ queryKey: ["my-distributions"] });
      queryClient.invalidateQueries({ queryKey: ["my-distribution-info"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "That didn't save."),
  });

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading your distributions…</p>;
  if (error) {
    return <p className="text-sm text-destructive">{(error as any)?.message ?? "Nothing to show."}</p>;
  }

  const rows = (data?.distributions ?? []) as any[];
  const groups = new Map<string, any[]>();
  for (const row of rows) {
    const key = String(row.investmentProfileId ?? "personal");
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  return (
    <div className="space-y-6">
      <MyInformationConfirmation />
      <InformationNeeded busy={confirmM.isPending} onConfirm={(lineId, shareDestination) => confirmM.mutate({ lineId, shareDestination })} />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">You have no distributions yet.</p>
      ) : null}

      {[...groups.entries()].map(([profileId, lines]) => (
        <Card key={profileId}>
          <CardHeader>
            <CardTitle className="text-base">Investments held under this profile</CardTitle>
            <CardDescription>
              Each of your investment profiles is kept separate, as it is legally.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {lines.map((l) => (
              <div key={l.id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{money(l.netCents)} {l.status === "Completed" ? "paid to you" : "net to you"}</span>
                  <Badge variant="outline">{STATUS_LABEL[l.status] ?? l.status}</Badge>
                  {l.status !== "Completed" && l.status !== "Sent" && l.timingLabel ? <Badge variant="outline">{l.timingLabel}</Badge> : l.paymentDate ? <Badge variant="outline">{l.paymentDate}</Badge> : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {money(l.grossCents)} gross · {money(l.withholdingCents)} tax withheld ·{" "}
                  {money(l.netCents)} net
                  {l.destinationEnding ? ` · to the account ending ${l.destinationEnding}` : ""}
                </p>
                {l.shares ? <p className="text-sm text-muted-foreground">{l.shares.toLocaleString()} shares{l.shareIssuer ? ` of ${l.shareIssuer}` : ""}{l.shareDestination ? ` · to ${l.shareDestination}` : ""}</p> : null}
                {l.payoutDateOptions?.length ? <ChoosePayoutDate line={l} /> : null}
                {l.confirmationRequired ? (
                  <ConfirmPayout line={l} busy={confirmM.isPending} onConfirm={(shareDestination) => confirmM.mutate({ lineId: l.id, shareDestination })} />
                ) : l.kind && l.status !== "Completed" ? <p className="mt-1 text-xs text-muted-foreground">Payout details confirmed.</p> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ))}

      <PaymentDestinations />
    </div>
  );
}

/** What the investor still needs to provide before an approved distribution can be paid. */
export function InformationNeeded({ busy, onConfirm }: { busy: boolean; onConfirm: (lineId: string, shareDestination: string | null) => void }) {
  const load = useServerFn(myDistributionInfoRequestsFn);
  const { data } = useQuery({ queryKey: ["my-distribution-info"], queryFn: () => load(), retry: false });
  const requests = (data?.requests ?? []) as any[];
  if (!requests.length) return null;
  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-lg">Information needed for your upcoming distribution</CardTitle>
        <CardDescription className="text-base">
          Payment is pending. Nothing has been sent yet. Complete the items below so your distribution can be paid.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {requests.map((r) => (
          <div key={r.lineId} className="space-y-3 rounded-md border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{r.fundName}</span>
              <Badge variant="outline">{r.distributionType}</Badge>
              <Badge variant="secondary">Upcoming, payment pending</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {money(r.grossCents)} gross · {money(r.withholdingCents)} tax withheld · {money(r.netCents)} net to you
            </p>
            <ol className="space-y-3">
              {(r.items as Array<{ key: string; label: string }>).map((item, index) => (
                <li key={item.key} className="space-y-2">
                  <p className="text-base">{index + 1}. {item.label}</p>
                  {item.key === "bank_details" ? (
                    <Button asChild size="sm" variant="outline"><a href="#payout-account">Add bank account</a></Button>
                  ) : item.key === "tax_form" || item.key === "tax_form_renewal" ? (
                    <Button asChild size="sm" variant="outline"><Link to="/tax">Open tax forms</Link></Button>
                  ) : item.key === "identity_check" ? (
                    <Button asChild size="sm" variant="outline"><Link to="/verify-identity">Start identity check</Link></Button>
                  ) : item.key === "payout_confirmation" ? (
                    <ConfirmPayout line={r} busy={busy} onConfirm={(shareDestination) => onConfirm(r.lineId, shareDestination)} />
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        ))}
        <p className="text-sm text-muted-foreground">
          For your protection, bank details are confirmed with you before any payment is made.
        </p>
      </CardContent>
    </Card>
  );
}

/** Where the investor asks for money to be sent. Changes are always verified. */
function PaymentDestinations() {
  const queryClient = useQueryClient();
  const load = useServerFn(myPaymentInstructionsFn);
  const request = useServerFn(requestPaymentInstructionFn);
  const openDoc = useServerFn(payoutInstructionDocumentUrlFn);

  const { data } = useQuery({
    queryKey: ["my-payment-instructions"],
    queryFn: () => load(),
    retry: false,
  });

  const [method, setMethod] = useState("wire");
  const [beneficiaryName, setBeneficiaryName] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [routingNumber, setRoutingNumber] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);

  const submit = useMutation({
    mutationFn: async () => {
      const instructionDocument = docFile
        ? { fileName: docFile.name, contentType: docFile.type || "application/octet-stream", base64: await fileToBase64(docFile) }
        : null;
      return request({
        data: {
          destination: {
            method,
            beneficiaryName,
            bankName,
            accountNumber,
            routingNumber,
            country: "US",
            currency: "USD",
          },
          instructionDocument,
        },
      });
    },
    onSuccess: () => {
      toast.success("Received. We'll verify these details with you before using them.");
      setAccountNumber("");
      setRoutingNumber("");
      setDocFile(null);
      setFileKey((k) => k + 1);
      queryClient.invalidateQueries({ queryKey: ["my-payment-instructions"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Those details weren't saved."),
  });

  return (
    <Card id="payout-account" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="text-base">Where your money is sent</CardTitle>
        <CardDescription>
          For your protection, new or changed bank details are verified with you independently and
          held for a short cooling-off period before any payment uses them.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="space-y-1 text-sm text-muted-foreground">
          {((data?.instructions ?? []) as any[]).map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2">
              <span>{i.bankName ?? i.method} ending {i.maskedAccount ?? "-"} · {i.status.replace(/_/g, " ")}{otherMethodsText(i.otherMethods)}</span>
              {i.hasDocument ? (
                <Button type="button" size="sm" variant="link" className="h-auto p-0" onClick={async () => { try { const r = await openDoc({ data: { instructionId: i.id } }); window.open(r.url, "_blank", "noopener,noreferrer"); } catch (e) { toast.error((e as Error).message); } }}>
                  View bank instructions ({i.documentName ?? "file"})
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <Label>How you want to be paid</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="wire">Bank wire</SelectItem>
                <SelectItem value="ach">Bank transfer (ACH)</SelectItem>
                <SelectItem value="custodian">Custodian account</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Name on the account</Label>
            <Input value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} />
          </div>
          <div>
            <Label>Bank</Label>
            <Input value={bankName} onChange={(e) => setBankName(e.target.value)} />
          </div>
          <div>
            <Label>Account number</Label>
            <Input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
          </div>
          <div>
            <Label>Routing number</Label>
            <Input value={routingNumber} onChange={(e) => setRoutingNumber(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <Label htmlFor="payout-wire-doc">Official bank wire instructions (PDF or image, optional)</Label>
            <Input key={fileKey} id="payout-wire-doc" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,application/pdf,image/*" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
            <p className="mt-1 text-xs text-muted-foreground">Attach the official wire instructions letter or voided check from your bank (up to 15 MB) so we can verify your details faster.</p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Wire and ACH into the same account count as one set of bank details. Saving again for the same account updates what is on file.</p>
        <Button disabled={submit.isPending || !accountNumber.trim() || (method !== "custodian" && !routingNumber.trim())} onClick={() => submit.mutate()}>
          {submit.isPending ? "Sending…" : "Submit these details"}
        </Button>
      </CardContent>
    </Card>
  );
}

const niceDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The investor picks one of the fund's set payment dates. A plan only; it never makes a payment. */
function ChoosePayoutDate({ line }: { line: any }) {
  const queryClient = useQueryClient();
  const choose = useServerFn(choosePayoutDateFn);
  const options = line.payoutDateOptions as string[];
  const [date, setDate] = useState<string>(options.includes(line.payoutDateChoice) ? line.payoutDateChoice : "");
  const m = useMutation({
    mutationFn: () => choose({ data: { lineId: line.id, date } }),
    onSuccess: () => {
      toast.success(`Your payment date is ${niceDate(date)}.`);
      queryClient.invalidateQueries({ queryKey: ["my-distributions"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "That didn't save."),
  });
  return (
    <fieldset className="mt-3 space-y-2 rounded-md bg-muted/40 p-3">
      <legend className="text-sm font-medium">Which date would you like to be paid?</legend>
      <div className="space-y-2">
        {options.map((d) => (
          <label key={d} htmlFor={`pay-date-${line.id}-${d}`} className="flex cursor-pointer items-center gap-3 rounded-md border bg-background p-3 text-sm has-[:checked]:border-primary">
            <input id={`pay-date-${line.id}-${d}`} type="radio" name={`pay-date-${line.id}`} className="h-4 w-4 accent-primary" checked={date === d} onChange={() => setDate(d)} />
            {niceDate(d)}
            {line.payoutDateChoice === d ? <Badge variant="secondary">Your current choice</Badge> : null}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">You can change this until the day before your date. If your bank details are not confirmed by then, you move to the next date.</p>
      <Button size="sm" disabled={m.isPending || !date || date === line.payoutDateChoice} onClick={() => m.mutate()}>
        {m.isPending ? "Saving…" : line.payoutDateChoice ? "Change my payment date" : "Choose my payment date"}
      </Button>
    </fieldset>
  );
}

function ConfirmPayout({ line, busy, onConfirm }: { line: any; busy: boolean; onConfirm: (shareDestination: string | null) => void }) {
  const [dest, setDest] = useState<string>(line.shareDestination ?? "");
  const needsShares = !!line.shares && line.kind !== "cash";
  const needsCash = line.kind !== "shares" && Number(line.netCents) > 0;
  return (
    <div className="mt-3 space-y-2 rounded-md bg-muted/40 p-3">
      <p className="text-sm font-medium">Confirm where this distribution should go</p>
      {needsCash && <p className="text-xs text-muted-foreground">Cash goes to your verified payout bank account below{line.destinationEnding ? ` (ending ${line.destinationEnding})` : ""}. To use a different account, add it below first.</p>}
      {needsShares && (
        <input aria-label="Brokerage or custodian account" className="h-9 w-full rounded-md border bg-background px-3 text-sm" placeholder="Brokerage / custodian and account number" value={dest} onChange={(e) => setDest(e.target.value)} />
      )}
      <Button size="sm" disabled={busy || (needsShares && dest.trim().length < 4)} onClick={() => onConfirm(needsShares ? dest.trim() : null)}>
        I confirm these details are correct
      </Button>
    </div>
  );
}
