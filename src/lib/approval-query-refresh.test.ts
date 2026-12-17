import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver, focusManager } from "@tanstack/react-query";
import { APPROVAL_QUERY_POLICY, installApprovalQueryRefresh } from "./approval-query-refresh";

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose());
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

function fixture() {
  vi.useFakeTimers();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const stop = installApprovalQueryRefresh(client);
  client.mount();
  cleanups.push(() => {
    stop();
    client.unmount();
    client.clear();
  });
  const staff = vi.fn(async () => ({ total: 3 }));
  const manager = vi.fn(async () => ({ applications: [] }));
  const staffObserver = new QueryObserver(client, {
    ...APPROVAL_QUERY_POLICY,
    queryKey: ["approvals-inbox"],
    queryFn: staff,
  });
  const managerObserver = new QueryObserver(client, {
    ...APPROVAL_QUERY_POLICY,
    queryKey: ["manager-approval-queue-count"],
    queryFn: manager,
  });
  cleanups.push(
    staffObserver.subscribe(() => {}),
    managerObserver.subscribe(() => {}),
  );
  return { client, staff, manager };
}

describe("approval counts refresh from saved changes", () => {
  it("reads once and does not rebuild during ten idle minutes", async () => {
    const { staff, manager } = fixture();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(staff).toHaveBeenCalledTimes(1);
    expect(manager).toHaveBeenCalledTimes(1);
  });

  it("refreshes both counts after a successful approval save", async () => {
    const { client, staff, manager } = fixture();
    await vi.advanceTimersByTimeAsync(0);
    await client
      .getMutationCache()
      .build(client, { mutationFn: async () => ({ approved: true }) })
      .execute(undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(staff).toHaveBeenCalledTimes(2);
    expect(manager).toHaveBeenCalledTimes(2);
  });

  it("does not refresh after a rejected or canceled save", async () => {
    const { client, staff, manager } = fixture();
    await vi.advanceTimersByTimeAsync(0);
    await expect(
      client
        .getMutationCache()
        .build(client, {
          mutationFn: async () => {
            throw new Error("Not saved");
          },
        })
        .execute(undefined),
    ).rejects.toThrow("Not saved");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(staff).toHaveBeenCalledTimes(1);
    expect(manager).toHaveBeenCalledTimes(1);
  });

  it("coalesces direct-save source invalidations without looping", async () => {
    const { client, staff, manager } = fixture();
    await vi.advanceTimersByTimeAsync(0);
    for (const key of [
      "fund-setup",
      "account-identity-queue",
      "manager-approvals",
      "sow-approvals",
      "staff-tasks",
    ]) {
      client.setQueryData([key], []);
      await client.invalidateQueries({ queryKey: [key] });
    }
    await vi.advanceTimersByTimeAsync(10_000);
    expect(staff).toHaveBeenCalledTimes(2);
    expect(manager).toHaveBeenCalledTimes(2);
  });

  it("does not rebuild when unrelated reads or preferences change", async () => {
    const { client, staff } = fixture();
    await vi.advanceTimersByTimeAsync(0);
    client.setQueryData(["theme-preferences"], "navy");
    await client.invalidateQueries({ queryKey: ["theme-preferences"] });
    await client.fetchQuery({ queryKey: ["fund-readiness"], queryFn: async () => [] });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(staff).toHaveBeenCalledTimes(1);
  });

  it("does not duplicate a screen's explicit count refresh", async () => {
    const { client, staff, manager } = fixture();
    await vi.advanceTimersByTimeAsync(0);
    client.setQueryData(["ops-work-queue"], []);
    await client.invalidateQueries({ queryKey: ["ops-work-queue"] });
    await client.invalidateQueries({ queryKey: ["approvals-inbox"] });
    await vi.advanceTimersByTimeAsync(100);
    expect(staff).toHaveBeenCalledTimes(2);
    expect(manager).toHaveBeenCalledTimes(2);
  });

  it("reuses counts on navigation and recovers when returning to a stale tab", async () => {
    const { client, staff } = fixture();
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    const another = new QueryObserver(client, {
      ...APPROVAL_QUERY_POLICY,
      queryKey: ["approvals-inbox"],
      queryFn: staff,
    });
    cleanups.push(another.subscribe(() => {}));
    expect(staff).toHaveBeenCalledTimes(1);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(staff).toHaveBeenCalledTimes(2);
  });

  it("keeps separate clients' counts isolated", async () => {
    const { client, staff } = fixture();
    await vi.advanceTimersByTimeAsync(0);
    const other = new QueryClient();
    cleanups.push(() => other.clear());
    await other
      .getMutationCache()
      .build(other, { mutationFn: async () => true })
      .execute(undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(staff).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(["approvals-inbox"])).toEqual({ total: 3 });
  });

  it("refreshes an inactive count on its next mount after a save", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const stop = installApprovalQueryRefresh(client);
    cleanups.push(() => {
      stop();
      client.clear();
    });
    client.setQueryData(["approvals-inbox"], { total: 1 });
    await client
      .getMutationCache()
      .build(client, { mutationFn: async () => true })
      .execute(undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(client.getQueryState(["approvals-inbox"])?.isInvalidated).toBe(true);
    const load = vi.fn(async () => ({ total: 2 }));
    const observer = new QueryObserver(client, {
      ...APPROVAL_QUERY_POLICY,
      queryKey: ["approvals-inbox"],
      queryFn: load,
    });
    cleanups.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(["approvals-inbox"])).toEqual({ total: 2 });
  });
});
