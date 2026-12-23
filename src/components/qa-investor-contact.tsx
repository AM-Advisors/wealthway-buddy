import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  InvestorContactEditor,
  type InvestorContactPatch,
  type InvestorContactPerson,
} from "@/components/investor-contact-editor";
import { Badge } from "@/components/ui/badge";
import {
  createQaInvestorContact,
  QA_CONTACT_ONBOARDING_ID,
} from "@/lib/qa-sandbox/investor-contact-fixture";
import type { QaState } from "@/lib/qa-sandbox/mock-server";
import { updateInvestorRecordFn } from "@/lib/investor-record.functions";

export function QaInvestorContactCheck({ state }: { state: QaState }) {
  const [editing, setEditing] = useState(false);
  const [, redraw] = useState(0);
  const update = useServerFn(updateInvestorRecordFn);
  const contact = (state.investorContact ??= createQaInvestorContact());
  const save = async (patch: InvestorContactPatch) => {
    try {
      const result = await update({
        data: { onboardingId: QA_CONTACT_ONBOARDING_ID, person: patch },
      });
      toast.success(
        result.suggested
          ? `${result.changed} saved; ${result.suggested} sent for review.`
          : result.changed
            ? "Saved"
            : "No changes",
      );
      redraw((value) => value + 1);
      return true;
    } catch (error) {
      toast.error((error as Error).message);
      return false;
    }
  };
  return (
    <section aria-label="Fictional investor contact correction" className="space-y-4">
      <div className="space-y-2">
        <Badge variant="secondary">Signed and funded investor</Badge>
        <p className="text-sm text-muted-foreground">
          An invented investor with an exclusive record and no login. Contact corrections save
          directly; protected details still require review.
        </p>
      </div>
      <InvestorContactEditor
        person={contact.person as InvestorContactPerson}
        profileType="individual"
        claimState="claimed"
        enteredBy="fund_manager"
        staff={false}
        removed={false}
        contactEditMode="direct"
        contactEmailMode="direct"
        detailsEditMode="suggest"
        editing={editing}
        onEditingChange={setEditing}
        onSave={save}
      />
    </section>
  );
}
