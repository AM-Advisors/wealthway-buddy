import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmPayoutDetails, payoutDetailsKey } from "@/components/confirm-payout-details";
import { InlinePayoutDatePicker } from "@/components/payout-timing";
import { fileToBase64 } from "@/components/fund-tabs/shared";
import { enterInvestorAmountFn, requestPaymentInstructionFn } from "@/lib/distributions.functions";

export type EntryRow = {
  lineId: string;
  investor: string;
  onboardingId: string | null;
  cashCents: number;
  destination: string | null;
  destinationVerified: boolean;
  bankDetailsInReview: boolean;
  enteredAmount: { originalCents: number; byRole: string; reason: string | null } | null;
};

export type EntryDateConfig = {
  setDates: boolean;
  dates: string[];
  choice: string | null;
  paid: boolean;
  canEdit: boolean;
};

const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Fund manager or Harmonious enters one investor's amount and bank details. Nothing is sent or paid. */
export function EnterForInvestor({ row, fundId, cashOnly, showRecordLink, dateConfig, onSaved }: { row: EntryRow; fundId: string; cashOnly: boolean; showRecordLink: boolean; dateConfig?: EntryDateConfig; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const saveAmount = useServerFn(enterInvestorAmountFn);
  const saveBank = useServerFn(requestPaymentInstructionFn);
  const qc = useQueryClient();
  const [amount, setAmount] = useState((row.cashCents / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState("wire");
  const [beneficiaryName, setBeneficiaryName] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [routingNumber, setRoutingNumber] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState<"amount" | "bank" | null>(null);

  async function submitAmount() {
    const n = Number(amount.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) return void toast.error("Enter an amount of zero or more.");
    if (reason.trim().length < 8) return void toast.error("Enter the reason for this amount (at least 8 characters).");
    setBusy("amount");
    try {
      const r = await saveAmount({ data: { lineId: row.lineId, newGrossCents: Math.round(n * 100), reason: reason.trim() } });
      const again = r.managerMustApproveAgain ? " The fund manager's earlier approval was set aside and managers were emailed to approve again." : "";
      toast.success((r.balances ? "Amount saved." : "Amount saved. The distribution no longer adds up, so adjust the other amounts before approval.") + again);
      setReason(""); onSaved();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }

  async function submitBank() {
    if (!row.onboardingId) return;
    if (!beneficiaryName.trim() || !bankName.trim() || accountNumber.trim().length < 4 || routingNumber.trim().length < 8) {
      return void toast.error("Enter the name on the account, the bank, the account number and the routing number or SWIFT code.");
    }
    setBusy("bank");
    try {
      const instructionDocument = docFile
        ? { fileName: docFile.name, contentType: docFile.type || "application/octet-stream", base64: await fileToBase64(docFile) }
        : null;
      await saveBank({ data: { onboardingId: row.onboardingId, offeringId: fundId, destination: { method, beneficiaryName: beneficiaryName.trim(), bankName: bankName.trim(), accountNumber: accountNumber.trim(), routingNumber: routingNumber.trim(), country: "US", currency: "USD" }, instructionDocument } });
      toast.success("Bank details saved. Confirm them once you have checked them with the investor.");
      await qc.invalidateQueries({ queryKey: payoutDetailsKey(row.onboardingId) });
      setAccountNumber(""); setRoutingNumber(""); setDocFile(null); setFileKey((k) => k + 1); onSaved();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Enter details</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Enter details for {row.investor}</DialogTitle>
            <DialogDescription>Saving here does not send anything to the investor and does not pay anything.</DialogDescription>
          </DialogHeader>

          {dateConfig?.setDates && (
            <section className="space-y-2 rounded-md border p-3">
              <h3 className="text-sm font-semibold">Requested payment date</h3>
              <p className="text-sm text-muted-foreground">Pick which of this distribution's dates the investor wants. Saved with your name and time; never sends money.</p>
              <InlinePayoutDatePicker
                lineId={row.lineId}
                investorName={row.investor}
                dates={dateConfig.dates}
                choice={dateConfig.choice}
                paid={dateConfig.paid}
                canEdit={dateConfig.canEdit}
                onSaved={onSaved}
              />
            </section>
          )}

          {cashOnly && (
            <section className="space-y-3 rounded-md border p-3">
              <h3 className="text-sm font-semibold">Amount for this investor</h3>
              {row.enteredAmount && <p className="text-sm text-muted-foreground">Calculated amount: {usd(row.enteredAmount.originalCents)}. Entered amount: {usd(row.cashCents)}{row.enteredAmount.reason ? `. Reason: ${row.enteredAmount.reason}` : ""}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor={`amt-${row.lineId}`}>Amount (USD)</Label><Input id={`amt-${row.lineId}`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
                <div className="sm:col-span-2"><Label htmlFor={`why-${row.lineId}`}>Reason</Label><Textarea id={`why-${row.lineId}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this amount differs from the calculated one" /></div>
              </div>
              <p className="text-xs text-muted-foreground">The distribution must still add up to the cent, and a different person gives the final approval.</p>
              <Button size="sm" onClick={submitAmount} disabled={busy !== null}>{busy === "amount" ? "Saving…" : "Save amount"}</Button>
            </section>
          )}

          <section className="space-y-3 rounded-md border p-3">
            <h3 className="text-sm font-semibold">Bank details for payment</h3>
            <p className="text-sm text-muted-foreground">The investor does not need to create an account or log in before you enter their bank details. Saving does not confirm their information or release a payment.</p>
            <p className="text-sm text-muted-foreground">
              {row.destinationVerified ? `On file and confirmed: ${row.destination ?? "bank account"}. Entering new details replaces it once confirmed and after a waiting period.`
                : row.bankDetailsInReview ? "Details are waiting to be confirmed. Saving again replaces them."
                : "Nothing confirmed is on file yet."}
            </p>
            {row.onboardingId && open ? <ConfirmPayoutDetails onboardingId={row.onboardingId} onConfirmed={onSaved} /> : null}
            {row.onboardingId ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>How they are paid</Label>
                    <Select value={method} onValueChange={setMethod}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="wire">Bank wire</SelectItem>
                        <SelectItem value="ach">Bank transfer (ACH)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div><Label htmlFor={`ben-${row.lineId}`}>Name on the account</Label><Input id={`ben-${row.lineId}`} value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} /></div>
                  <div><Label htmlFor={`bank-${row.lineId}`}>Bank</Label><Input id={`bank-${row.lineId}`} value={bankName} onChange={(e) => setBankName(e.target.value)} /></div>
                  <div><Label htmlFor={`rt-${row.lineId}`}>Routing number or SWIFT</Label><Input id={`rt-${row.lineId}`} value={routingNumber} onChange={(e) => setRoutingNumber(e.target.value)} autoComplete="off" data-private /></div>
                  <div className="sm:col-span-2"><Label htmlFor={`acct-${row.lineId}`}>Account number</Label><Input id={`acct-${row.lineId}`} value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} autoComplete="off" data-private /></div>
                  <div className="sm:col-span-2">
                    <Label htmlFor={`doc-${row.lineId}`}>Official bank wire instructions (PDF or image, optional)</Label>
                    <Input key={fileKey} id={`doc-${row.lineId}`} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,application/pdf,image/*" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
                    <p className="mt-1 text-xs text-muted-foreground">Attach the official wire instructions letter from the investor's bank (up to 15 MB).</p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">Only the last digits are shown after saving. The details are confirmed with the investor, as a separate step, before they can be used.</p>
                <Button size="sm" onClick={submitBank} disabled={busy !== null}>{busy === "bank" ? "Saving…" : "Save bank details"}</Button>
              </>
            ) : <p className="text-sm text-muted-foreground">This line is not linked to an investor record, so bank details can't be entered here.</p>}
          </section>

          {showRecordLink && row.onboardingId && (
            <section className="space-y-2 rounded-md border p-3">
              <h3 className="text-sm font-semibold">Contact details and tax form</h3>
              <p className="text-sm text-muted-foreground">Correct the mailing address, phone or email and add a signed tax form on the investor's record.</p>
              <Button asChild size="sm" variant="outline"><Link to="/manager/fund/$fundId/investor/$onboardingId" params={{ fundId, onboardingId: row.onboardingId }}>Open investor record</Link></Button>
            </section>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
