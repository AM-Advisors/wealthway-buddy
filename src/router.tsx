import { MutationCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { installApprovalQueryRefresh } from "./lib/approval-query-refresh";

/** Any fund-related query refreshes after any successful save, so a value entered on one tab shows on Fund Setup and Readiness too. */
const isFundKey = (k: unknown) => typeof k === "string" && /fund|readiness|launch|setup|offering/i.test(k);

export const getRouter = () => {
  const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Returning to a tab reuses very recent reads; mutations still invalidate their own keys immediately.
        staleTime: 30_000,
      },
    },
    mutationCache: new MutationCache({
      onSuccess: () => { void queryClient.invalidateQueries({ predicate: (q) => isFundKey(q.queryKey[0]) }); },
    }),
  });

  installApprovalQueryRefresh(queryClient);

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // A pointer crossing several menu items must not repeatedly preload the same pages.
    defaultPreloadStaleTime: 15_000,
    // Touching or pointing at a link starts loading that page, so it is ready by the click.
    defaultPreload: "intent",
  });

  return router;
};
