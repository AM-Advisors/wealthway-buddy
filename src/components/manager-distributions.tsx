import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, CheckCircle2, Clock3, DollarSign, Info, ShieldCheck, Users, Wallet } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DistributionInfoRequests } from "@/components/distribution-info-requests";
import { DistributionBankFileButton } from "@/components/distribution-bank-file-button";
import { DISTRIBUTION_TYPE_LABELS, managerApprovalState } from "@/lib/distributions-model";
import {
  managerApproveDistributionFn,
  managerDistributionBoardFn,
} from "@/lib/distributions.functions";

const money = (cents: number | null | undefined) =>
  typeof cents === "number"
    ? (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "Not recorded";

const statusLabel = (status: unknown) => String(status ?? "pending").replaceAll("_", " ");

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "IN";

/** What a fund manager sees: progress, totals and approved bank instructions for distribution work. */
export function ManagerDistributions({ offeringId, batchId }: { offeringId?: string; batchId?: string } = {}) {
  const queryClient = useQueryClient();
  const load = useServerFn(managerDistributionBoardFn);
  const approve = useServerFn(managerApproveDistributionFn);

  const { data, isLoading, error } = useQuery({
    queryKey: ["manager-distributions", offeringId ?? "all"],
    queryFn: () => load({ data: { offeringId: offeringId ?? null } }),
    retry: false,
  });

  const approveM = useMutation({
    mutationFn: (batchId: string) => approve({ data: { batchId } }),
    onSuccess: (r: any) => {
      toast.success(
        r?.informationNeeded
          ? `Approved. ${r.informationRequested} of ${r.informationNeeded} investors missing information were emailed their notice and what is needed.`
          : "Approved. Harmonious gives the final approval before anything is sent.",
      );
      queryClient.invalidateQueries({ queryKey: ["manager-distributions"] });
      queryClient.invalidateQueries({ queryKey: ["distribution-info-status"] });
      queryClient.invalidateQueries({ queryKey: ["distribution-sheet"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "That approval didn't go through."),
  });

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading distributions…</p>;
  if (error) {
    return (
      <p className="text-sm text-destructive">
        {(error as any)?.message ?? "These distributions aren't available to you."}
      </p>
    );
  }

  const batches = ((data?.batches ?? []) as any[]).filter((b) => !batchId || String(b.id) === batchId);
  const lines = ((data?.lines ?? []) as any[]).filter((l) => !batchId || String(l.batchId) === batchId);

  return (
    <div className="space-y-5">
      {batches.length === 0 ? (
        <Card className="border-dashed bg-muted/20 shadow-none">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="font-medium">No distributions yet</p>
              <p className="mt-1 text-sm text-muted-foreground">When a distribution is prepared, its review and investor breakdown will appear here.</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {batches.map((b) => {
        const batchLines = lines.filter((l) => l.batchId === b.id);
        const isApproving = approveM.isPending && approveM.variables === b.id;
        const typeLabel = DISTRIBUTION_TYPE_LABELS[b.distributionType as keyof typeof DISTRIBUTION_TYPE_LABELS] ?? b.distributionType;
        const approval = managerApprovalState(b);
        const metrics = [
          { label: "Gross distribution", value: money(b.totalGrossCents), icon: DollarSign },
          { label: "Withholding", value: b.withholdingClientResponsible ? "Client" : money(b.totalWithholdingCents), icon: ShieldCheck },
          { label: "Net to investors", value: money(b.totalNetCents), icon: Wallet },
          { label: "Investors", value: String(b.recipientCount ?? batchLines.length), icon: Users },
        ];

        return (
          <Card key={b.id} className="overflow-hidden shadow-sm">
            <CardHeader className="gap-5 bg-muted/20">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={approval.canApprove ? "secondary" : b.managerApproved || b.finalApproved ? "default" : "outline"} className="gap-1.5">
                      {approval.canApprove ? (
                        <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : b.managerApproved || b.finalApproved ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {approval.badge}
                    </Badge>
                    <Badge variant="outline">{typeLabel}</Badge>
                  </div>
                  <div>
                    <CardTitle className="text-xl leading-tight">{b.title ?? "Distribution"}</CardTitle>
                    <CardDescription className="mt-2 max-w-2xl leading-6">{approval.description}</CardDescription>
                  </div>
                </div>
                <div className="shrink-0 sm:text-right">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Net to investors</p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight text-primary">{money(b.totalNetCents)}</p>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-6 pt-6">
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {metrics.map(({ label, value, icon: Icon }) => (
                  <div key={label} className="rounded-lg border bg-background p-4">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <dt className="text-xs font-medium">{label}</dt>
                    </div>
                    <dd className="mt-2 text-lg font-semibold tracking-tight">{value}</dd>
                  </div>
                ))}
              </dl>

              {["approved", "executing"].includes(String(b.status)) && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/20 p-3">
                  <DistributionBankFileButton batchId={String(b.id)} variant="outline" />
                  <p className="text-xs leading-5 text-muted-foreground">Full payout instructions for the bank. Each download is recorded; this does not send a payment.</p>
                </div>
              )}

              <section
                aria-label="Manager approval"
                className={`rounded-lg border p-4 sm:p-5 ${approval.canApprove ? "border-primary/20 bg-primary/5" : "bg-muted/20"}`}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background text-primary shadow-sm">
                      {approval.canApprove ? (
                        <Check className="h-5 w-5" aria-hidden="true" />
                      ) : b.managerApproved || b.finalApproved ? (
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Info className="h-5 w-5" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-semibold">{approval.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">{approval.body}</p>
                    </div>
                  </div>
                  {approval.canApprove ? (
                    <Button className="shrink-0" disabled={approveM.isPending} onClick={() => approveM.mutate(b.id)}>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      {isApproving ? "Approving…" : "Approve distribution"}
                    </Button>
                  ) : null}
                </div>
              </section>

              {b.managerApproved ? <DistributionInfoRequests batchId={b.id} /> : null}

              <section aria-label="Investor breakdown" className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">Investor breakdown</h3>
                    <p className="mt-1 text-sm text-muted-foreground">Gross amount, {b.withholdingClientResponsible ? "client-owned withholding" : "withholding"} and net payment for each investor.</p>
                  </div>
                  <Badge variant="outline">{batchLines.length} investors</Badge>
                </div>

                <div className="overflow-hidden rounded-lg border">
                  <div className="hidden grid-cols-[minmax(120px,1.4fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(100px,0.7fr)] gap-3 bg-muted/40 px-4 py-3 text-xs font-medium text-muted-foreground sm:grid">
                    <span>Investor</span>
                    <span>Gross</span>
                    <span>Withholding</span>
                    <span>Net</span>
                    <span>Payment status</span>
                  </div>
                  <div className="divide-y">
                    {batchLines.map((l) => {
                      const name = String(l.displayName ?? "Investor");
                      return (
                        <div
                          key={l.id}
                          className="grid gap-4 px-4 py-4 sm:grid-cols-[minmax(120px,1.4fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(100px,0.7fr)] sm:items-center sm:gap-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary" aria-hidden="true">
                              {initials(name)}
                            </div>
                            <p className="min-w-0 text-sm font-medium leading-5">{name}</p>
                          </div>
                          <div className="grid grid-cols-2 gap-3 sm:contents">
                            <div>
                              <p className="text-xs text-muted-foreground sm:hidden">Gross</p>
                              <p className="mt-1 whitespace-nowrap text-sm sm:mt-0">{money(l.grossCents)}</p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground sm:hidden">Withholding</p>
                              <p className="mt-1 whitespace-nowrap text-sm sm:mt-0">{b.withholdingClientResponsible ? "Client" : money(l.withholdingCents)}</p>
                            </div>
                            <div className="col-span-2 sm:col-span-1">
                              <p className="text-xs text-muted-foreground sm:hidden">Net</p>
                              <p className="mt-1 whitespace-nowrap text-sm font-medium sm:mt-0">{money(l.netCents)}</p>
                            </div>
                          </div>
                          <div>
                            <Badge variant="outline" className="w-fit capitalize">{statusLabel(l.paymentState)}</Badge>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  Harmonious and this fund's manager can use the bank instructions for distribution work. Verification and payment safeguards still apply.
                </p>
              </section>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
