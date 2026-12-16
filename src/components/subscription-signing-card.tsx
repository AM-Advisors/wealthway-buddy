import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SUBSCRIPTION_SIGNING_LABELS, SUBSCRIPTION_SIGNING_METHODS, type SubscriptionSigningMethod } from "@/lib/subscription-commitment";
import { getSubscriptionSigningFn, setSubscriptionSigningFn } from "@/lib/subscription-record.functions";
import { CLASS_SIGNING_LABELS, CLASS_SIGNING_MODES, type ClassSigningMode } from "@/lib/class-agreements";
import { getClassSigningFn, setClassSigningFn } from "@/lib/class-agreements.functions";

/** Fund manager / Harmonious choice of how investors sign the Subscription Agreement. */
export function SubscriptionSigningCard({ offeringId }: { offeringId: string }) {
  const qc = useQueryClient();
  const load = useServerFn(getSubscriptionSigningFn);
  const save = useServerFn(setSubscriptionSigningFn);
  const q = useQuery({ queryKey: ["subscription-signing", offeringId], queryFn: () => load({ data: { offeringId } }), retry: false });
  const m = useMutation({
    mutationFn: (method: SubscriptionSigningMethod) => save({ data: { offeringId, method } }),
    onSuccess: () => { toast.success("Signing choice saved"); void qc.invalidateQueries({ queryKey: ["subscription-signing", offeringId] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const loadClass = useServerFn(getClassSigningFn);
  const saveClass = useServerFn(setClassSigningFn);
  const cq = useQuery({ queryKey: ["class-signing", offeringId], queryFn: () => loadClass({ data: { offeringId } }), retry: false });
  const cm = useMutation({
    mutationFn: (mode: ClassSigningMode) => saveClass({ data: { offeringId, mode } }),
    onSuccess: () => { toast.success("Signing choice saved"); void qc.invalidateQueries({ queryKey: ["class-signing", offeringId] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (q.error) return null;
  const current = q.data?.method ?? null;
  return (
    <>
    <Card>
      <CardHeader>
        <CardTitle className="text-base">How investors sign the Subscription Agreement</CardTitle>
        <CardDescription>
          Either way produces the same signed Subscription Agreement record for this fund. Other documents that need a signature keep their own signing window. A change only affects investors who haven't signed yet.
          {q.data && !current ? " No choice is saved yet, so this fund follows its document settings." : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2" role="radiogroup" aria-label="How investors sign the Subscription Agreement">
        {SUBSCRIPTION_SIGNING_METHODS.map((method) => {
          const l = SUBSCRIPTION_SIGNING_LABELS[method];
          const on = current === method;
          return (
            <button key={method} type="button" role="radio" aria-checked={on} disabled={!q.data || m.isPending}
              onClick={() => !on && m.mutate(method)}
              className={`w-full rounded-md border p-3 text-left transition-colors ${on ? "border-primary bg-primary/5" : "hover:bg-muted/40"}`}>
              <span className="block text-sm font-medium">{l.title}</span>
              <span className="block text-xs text-muted-foreground">{l.detail}</span>
            </button>
          );
        })}
      </CardContent>
    </Card>
    {cq.data?.multipleClasses ? (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">When an investor is in more than one class</CardTitle>
          <CardDescription>
            Choose whether the investor signs once for the whole investment or signs a separate agreement for each class. The amount in each class is assigned on the investor's record either way. A change only affects investors who haven't submitted yet.
            {!cq.data.saved ? " No choice is saved yet, so investors sign once for the whole investment." : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2" role="radiogroup" aria-label="How an investor in more than one class signs">
          {CLASS_SIGNING_MODES.map((mode) => {
            const l = CLASS_SIGNING_LABELS[mode];
            const on = cq.data.saved && cq.data.mode === mode;
            return (
              <button key={mode} type="button" role="radio" aria-checked={on} disabled={cm.isPending}
                onClick={() => !on && cm.mutate(mode)}
                className={`w-full rounded-md border p-3 text-left transition-colors ${on ? "border-primary bg-primary/5" : "hover:bg-muted/40"}`}>
                <span className="block text-sm font-medium">{l.title}</span>
                <span className="block text-xs text-muted-foreground">{l.detail}</span>
              </button>
            );
          })}
        </CardContent>
      </Card>
    ) : null}
    </>
  );
}
