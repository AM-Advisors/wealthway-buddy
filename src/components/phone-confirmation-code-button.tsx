import { useState } from "react";

import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { PhoneCall } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PHONE_CODE_MINUTES, formatPhoneCode } from "@/lib/account-confirmation-model";
import { CLIENT_ORIGIN_DEFAULT } from "@/lib/app-origins";
import { issueAccountConfirmationCode } from "@/lib/user-access.functions";

/** Fallback when the confirmation email cannot be delivered: staff read a one-time code to the person by phone. */
export function PhoneConfirmationCodeButton({ userId, email }: { userId: string; email: string }) {
  const issue = useServerFn(issueAccountConfirmationCode);
  const [open, setOpen] = useState(false);
  const [onCall, setOnCall] = useState(false);
  const mutation = useMutation({ mutationFn: () => issue({ data: { userId } }) });
  const page = `${CLIENT_ORIGIN_DEFAULT.replace("https://", "")}/auth/confirm-code`;

  function change(next: boolean) {
    setOpen(next);
    if (!next) { setOnCall(false); mutation.reset(); }
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <PhoneCall className="mr-2 h-4 w-4" />
        Confirm by phone instead
      </Button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm by phone</DialogTitle>
            <DialogDescription>
              Use this only when the confirmation email cannot reach {email}. The code alone does nothing: the person must also enter their email and the password they chose.
            </DialogDescription>
          </DialogHeader>
          {mutation.data ? (
            <div className="space-y-3">
              <p className="text-sm">Read this code to them now. It works once and lasts {PHONE_CODE_MINUTES} minutes.</p>
              <p aria-label="Confirmation code" className="rounded-md border bg-muted p-4 text-center font-mono text-3xl tracking-widest">{formatPhoneCode(mutation.data.code)}</p>
              <p className="text-sm">Ask them to open <span className="font-medium">{page}</span> and enter their email, password and this code.</p>
              <p className="text-sm text-muted-foreground">This code is shown only now. Do not send it by email or save it anywhere.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm">Call the person on the phone number saved on their record, not a number from an email or message.</p>
              <div className="flex items-start gap-3">
                <Checkbox id="on-call" checked={onCall} onCheckedChange={(v) => setOnCall(v === true)} className="mt-1" />
                <Label htmlFor="on-call" className="text-sm leading-normal">I am speaking with this person on the phone number saved on their record.</Label>
              </div>
              {mutation.error ? <p role="alert" className="text-sm text-destructive">{mutation.error instanceof Error ? mutation.error.message : "The code could not be created."}</p> : null}
            </div>
          )}
          <DialogFooter>
            {mutation.data
              ? <Button type="button" onClick={() => change(false)}>Done</Button>
              : <Button type="button" disabled={!onCall || mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? "Creating…" : "Show code"}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
