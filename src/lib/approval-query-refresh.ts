import type { QueryClient } from "@tanstack/react-query";

/** Initial read, explicit save invalidation, or stale focus/reconnect recovery; never a polling clock. */
export const APPROVAL_QUERY_POLICY = {
  refetchInterval: false,
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
  refetchOnMount: (query: { state: { isInvalidated: boolean } }) => query.state.isInvalidated,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: false,
} as const;

const approvalKeys = new Set(["approvals-inbox", "manager-approval-queue-count"]);
const isApprovalKey = (key: unknown) => typeof key === "string" && approvalKeys.has(key);
const isApprovalSource = (key: unknown) =>
  typeof key === "string" &&
  /fund|readiness|onboarding|investor|application|approval|queue|account-identity|entity-verification|journal|accounting|recon|bank|valuation|nav|allocation|financial|document|sow|pricing|contract|distribution|payment|request|task|compliance|exception/i.test(
    key,
  );

/** Per-client coordination: saves and their many local invalidations become one count refresh. */
export function installApprovalQueryRefresh(client: QueryClient) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let before = new Map<string, number>();
  const requestRefresh = () => {
    if (timer !== undefined) return;
    before = new Map(
      client
        .getQueryCache()
        .getAll()
        .filter((q) => isApprovalKey(q.queryKey[0]))
        .map((q) => [q.queryHash, q.state.dataUpdateCount]),
    );
    if (!before.size) return;
    timer = setTimeout(() => {
      timer = undefined;
      // An existing screen may already have refreshed this query in its onSuccess handler.
      void client.invalidateQueries({
        predicate: (q) =>
          isApprovalKey(q.queryKey[0]) && before.get(q.queryHash) === q.state.dataUpdateCount,
      });
    }, 100);
  };
  const unsubscribeQueries = client.getQueryCache().subscribe((event) => {
    if (
      event.type === "updated" &&
      event.action.type === "invalidate" &&
      !isApprovalKey(event.query.queryKey[0]) &&
      isApprovalSource(event.query.queryKey[0])
    )
      requestRefresh();
  });
  const unsubscribeMutations = client.getMutationCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "success") requestRefresh();
  });
  return () => {
    unsubscribeQueries();
    unsubscribeMutations();
    if (timer !== undefined) clearTimeout(timer);
  };
}
