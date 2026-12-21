import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MailPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { resendAccountConfirmation } from "@/lib/user-access.functions";

export function ResendConfirmationButton({ userId, email }: { userId: string; email: string }) {
  const resend = useServerFn(resendAccountConfirmation);
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => resend({ data: { userId } }),
    onSuccess: async () => {
      toast.success(`A new confirmation email was sent to ${email}.`);
      await qc.invalidateQueries({ queryKey: ["person-activity", userId] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The confirmation email could not be sent."),
  });

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={mutation.isPending}
      onClick={() => {
        if (window.confirm(`Send a new confirmation email to ${email}?`)) mutation.mutate();
      }}
    >
      <MailPlus className="mr-2 h-4 w-4" />
      {mutation.isPending ? "Sending…" : "Send new confirmation email"}
    </Button>
  );
}
