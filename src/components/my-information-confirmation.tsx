import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmMyInformationFn, myInfoConfirmationsFn } from "@/lib/investor-info-confirmation.functions";

type Request = { id: string; fundName: string; details: Array<{ label: string; value: string; missing: boolean }>; items: Array<{ key: string; label: string }> };

/** The investor reviews what is on file for them and confirms it before a distribution. */
export function MyInformationConfirmation() {
  const queryClient = useQueryClient();
  const load = useServerFn(myInfoConfirmationsFn);
  const confirm = useServerFn(confirmMyInformationFn);
  const { data } = useQuery({ queryKey: ["my-info-confirmations"], queryFn: () => load(), retry: false });
  const confirmM = useMutation({
    mutationFn: (confirmationId: string) => confirm({ data: { confirmationId } }),
    onSuccess: (r: any) => {
      toast.success(r?.stillNeeded ? "Thank you, your confirmation is recorded. Please also complete the items still needed." : "Thank you, your information is confirmed.");
      queryClient.invalidateQueries({ queryKey: ["my-info-confirmations"] });
      queryClient.invalidateQueries({ queryKey: ["info-confirmations"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "That didn't save."),
  });
  const requests = (data?.requests ?? []) as Request[];
  if (!requests.length) return null;
  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-lg">Please confirm your information</CardTitle>
        <CardDescription className="text-base">
          Your fund is preparing for an upcoming distribution. Check that the details below are correct so yours reaches you without delay. Your payment waits until you confirm. No payment has been sent yet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {requests.map((r) => (
          <section key={r.id} aria-label={`Information for ${r.fundName}`} className="space-y-4 rounded-md border p-4">
            <p className="text-base font-medium">{r.fundName}</p>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
              {r.details.map((d) => (
                <div key={d.label} className="contents">
                  <dt className="text-sm text-muted-foreground">{d.label}</dt>
                  <dd className={`min-w-0 break-words text-base ${d.missing ? "font-medium text-destructive" : ""}`}>{d.value}</dd>
                </div>
              ))}
            </dl>
            {r.items.length ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">Still needed from you</p>
                <ol className="space-y-2">
                  {r.items.map((item, index) => (
                    <li key={item.key} className="space-y-1">
                      <p className="text-base">{index + 1}. {item.label}</p>
                      {item.key === "bank_details" ? (
                        <Button asChild size="sm" variant="outline"><a href="#payout-account">Add bank account</a></Button>
                      ) : item.key === "tax_form" || item.key === "tax_form_renewal" ? (
                        <Button asChild size="sm" variant="outline"><Link to="/tax">Open tax forms</Link></Button>
                      ) : item.key === "identity_check" ? (
                        <Button asChild size="sm" variant="outline"><Link to="/verify-identity">Start identity check</Link></Button>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={confirmM.isPending} onClick={() => confirmM.mutate(r.id)}>Yes, this is correct</Button>
              <Button asChild variant="outline"><Link to="/accounts">Something has changed</Link></Button>
            </div>
            <p className="text-sm text-muted-foreground">
              If something has changed, update it first, then come back and confirm. Your fund contact can also correct your email, phone or address for you.
            </p>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

/** On the investor's personal onboarding page: points to the page where they confirm and add anything missing. */
export function InformationConfirmationPrompt() {
  const load = useServerFn(myInfoConfirmationsFn);
  const { data } = useQuery({ queryKey: ["my-info-confirmations"], queryFn: () => load(), retry: false });
  const requests = (data?.requests ?? []) as Request[];
  if (!requests.length) return null;
  const needed = requests.reduce((n, r) => n + r.items.length, 0);
  return (
    <Card className="mb-6 border-primary">
      <CardHeader>
        <CardTitle className="text-lg">Please confirm your information</CardTitle>
        <CardDescription className="text-base">
          Your fund is preparing for an upcoming distribution. Confirm your details{needed ? " and add what is still needed, such as the bank account you want paid and your tax form" : ""}. Your payment waits until you confirm.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild size="lg"><Link to="/investor-distributions">Confirm my information</Link></Button>
      </CardContent>
    </Card>
  );
}
