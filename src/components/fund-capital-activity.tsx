import { CapitalCallsCard } from "@/components/fund-tabs/capital-calls-card";
import { FundDistributions } from "@/components/fund-distributions";

/** One fund section, reusing both existing workflows without changing authority. */
export function FundCapitalActivity({ fundId, mode }: { fundId: string; mode: "client" | "harmonious" }) {
  return (
    <section aria-label="Capital calls & distributions" className="space-y-6">
      <CapitalCallsCard fundId={fundId} staff={mode === "harmonious"} />
      <div id="distributions" className="scroll-mt-4">
        <FundDistributions fundId={fundId} mode={mode} />
      </div>
    </section>
  );
}
