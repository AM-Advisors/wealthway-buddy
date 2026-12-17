import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { FinancialCopyView } from "@/components/fund-tabs/financial-copy-view";
import { fmtDate } from "@/components/fund-tabs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { openOutsideShareFn, requestOutsideCodeFn } from "@/lib/fund-shares.functions";
import { privateHead } from "@/lib/marketing/seo";

export const Route = createFileRoute("/financial-link/$token")({
  head: () => privateHead("Shared fund financials | Harmonious"),
  component: Page,
});

/** Private link for someone outside the fund: an emailed code is needed each time it is opened. */
function Page() {
  const { token } = Route.useParams();
  const request = useServerFn(requestOutsideCodeFn);
  const open = useServerFn(openOutsideShareFn);
  const [code, setCode] = useState("");
  const ask = useMutation({ mutationFn: () => request({ data: { token } }) });
  const view = useMutation({ mutationFn: () => open({ data: { token, code: code.trim() } }) });
  const copy = view.data;
  return (
    <main className="mx-auto min-h-screen max-w-4xl space-y-5 p-4 sm:p-8">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Harmonious
        </p>
        <h1 className="text-2xl font-semibold">Shared fund financials</h1>
      </header>
      {copy ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{copy.what}</CardTitle>
            <CardDescription>
              {fmtDate(copy.start)} to {fmtDate(copy.end)}. To open this again later you will need a
              new code.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FinancialCopyView
              snapshot={copy.snapshot}
              fullLedger={false}
              status={copy.approvedAt ? `Approved on ${fmtDate(copy.approvedAt)}` : "Shared copy"}
            />
          </CardContent>
        </Card>
      ) : (
        <Card className="mx-auto max-w-md">
          <CardHeader>
            <CardTitle className="text-lg">Confirm it is you</CardTitle>
            <CardDescription>
              We email a 6-digit code to the address this link was sent to. Nothing is shown until
              the code is entered.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!ask.data ? (
              <Button className="w-full" disabled={ask.isPending} onClick={() => ask.mutate()}>
                {ask.isPending ? "Sending…" : "Email me a code"}
              </Button>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  view.mutate();
                }}
              >
                <p className="text-base">
                  A code was sent to {ask.data.sentTo}. It works for 10 minutes.
                </p>
                <div className="space-y-1">
                  <Label htmlFor="share-code">6-digit code</Label>
                  <Input
                    id="share-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={code.length !== 6 || view.isPending}
                >
                  {view.isPending ? "Opening…" : "Open the copy"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  disabled={ask.isPending}
                  onClick={() => {
                    setCode("");
                    view.reset();
                    ask.mutate();
                  }}
                >
                  Send a new code
                </Button>
              </form>
            )}
            {ask.error ? (
              <p role="alert" className="text-base text-destructive">
                {(ask.error as Error).message}
              </p>
            ) : null}
            {view.error ? (
              <p role="alert" className="text-base text-destructive">
                {(view.error as Error).message}
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}
    </main>
  );
}
