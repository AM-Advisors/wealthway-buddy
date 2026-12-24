import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { transferTemplateBillingFn } from "@/lib/transfer-billing.functions";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
export function TransferTemplateBilling() {
  const load = useServerFn(transferTemplateBillingFn); const q = useQuery({ queryKey: ["transfer-template-billing"], queryFn: () => load({ data: {} }), retry: false });
  if (q.error) return <p role="alert">{q.error.message}</p>;
  if (!q.data?.fees.length) return null;
  return <Card><CardHeader><CardTitle className="text-lg">Transfer template fees for billing review</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm">Approved transfers only. No charge or invoice is automatic. Client-paid fees appear in the invoice preview for the approval period; investor-paid fees need billing staff to confirm the payer's billing arrangement, never charge the client instead.</p>{q.data.fees.map(f => <div key={f.id} className="rounded-lg border p-3"><p className="font-medium">{f.fundName} · {(f.cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}</p><p>Payer: {f.payer === "client" ? "Fund's client" : f.payer === "transferor" ? "Transferring investor" : "New holder"} · Approved {f.date}</p>{f.payer === "client" && !f.clientId ? <p className="text-sm">Connect this fund to its client before preparing an invoice.</p> : null}<p className="text-sm text-muted-foreground">Reference: transfer_template:{f.id}</p></div>)}</CardContent></Card>;
}