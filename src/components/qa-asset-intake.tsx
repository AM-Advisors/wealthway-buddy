import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AssetManager } from "@/components/fund-tabs/asset-manager";
import { assetConnectionsFn } from "@/lib/asset-intake.functions";

/** Fictional check of adding an asset from its agreement. Every call is answered by invented data. */
export function QaAssetIntakeCheck({ fundId }: { fundId: string }) {
  const load = useServerFn(assetConnectionsFn);
  const q = useQuery({ queryKey: ["qa-asset-intake", fundId], queryFn: () => load({ data: { fundId } }) });
  const assets = ((q.data as unknown as { qaAssets?: unknown[] } | undefined)?.qaAssets ?? []) as any[];
  return (
    <section aria-label="Add asset from agreement" className="space-y-3">
      <p className="text-sm text-muted-foreground">Fictional fund assets. Choose any small file: a name containing "robotics" matches the existing asset, any other name reads as a new company. Nothing is uploaded or saved.</p>
      <AssetManager fundId={fundId} assets={assets} loading={q.isPending} />
    </section>
  );
}
