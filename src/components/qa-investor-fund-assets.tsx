import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FundInvestorSharing } from "@/components/fund-investor-sharing";
import { InvestorFundAssets, type AssetSearch } from "@/components/investor-fund-assets";
import { QA_ASSET_ONBOARDING, type QaInvestorAssets } from "@/lib/qa-sandbox/investor-fund-assets-fixture";
import { QA_FUND_ID } from "@/lib/qa-sandbox/fictional-data";
import { investmentTabsFor } from "@/lib/investment-workspace";
export function QaInvestorFundAssets({ state }: { state: QaInvestorAssets }) {
  const qc = useQueryClient();
  const scenario = (mode: QaInvestorAssets["mode"]) => { state.mode = mode; void qc.invalidateQueries({ queryKey: ["investor-fund-assets"] }); };
  const [section, setSection] = useState<"assets" | "fundDetails">("assets");
  const [search, setSearch] = useState<AssetSearch>({ q: "", sort: "name", page: 1 });
  return <section aria-label="Fictional investor fund assets" className="space-y-5"><p className="text-sm text-muted-foreground">Fictional fund, marks and exact-position allocation only. No real fund settings change.</p><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => scenario("empty")}>Simulate empty assets</Button><Button variant="outline" onClick={() => scenario("error")}>Simulate read failure</Button><Button variant="outline" onClick={() => scenario("shared")}>Restore fictional assets</Button></div><FundInvestorSharing fundId={QA_FUND_ID} /><h2 className="text-xl font-semibold">My investment: Fablewood Ventures I LP</h2><nav aria-label="Fictional investment sections" className="flex flex-wrap gap-2">{investmentTabsFor(true).filter((t) => t.id === "assets" || t.id === "fundDetails").map((t) => <Button key={t.id} variant={section === t.id ? "default" : "outline"} onClick={() => setSection(t.id as typeof section)}>{t.title}</Button>)}</nav><InvestorFundAssets onboardingId={QA_ASSET_ONBOARDING} section={section} search={search} onSearch={setSearch} /></section>;
}
