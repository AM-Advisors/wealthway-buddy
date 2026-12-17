import { describe, expect, it } from "vitest";
import { ActivitySessionQueue } from "./activity-session-queue";

describe("activity identity binding", () => {
  it("does not attach signed-out activity to a later sign-in", () => {
    const queue = new ActivitySessionQueue<string>();
    queue.enqueue("anonymous click");
    queue.setIdentity("person-a");
    expect(queue.take(40)).toBeNull();
  });

  it("records all queued signed-in events without requiring identity verification", () => {
    const queue = new ActivitySessionQueue<string>();
    queue.setIdentity("person-a");
    queue.enqueue("onboarding page");
    queue.enqueue("onboarding click");
    const batch = queue.take(40);
    expect(batch?.events).toEqual(["onboarding page", "onboarding click"]);
    expect(batch && queue.isCurrent(batch, "person-a")).toBe(true);
    expect(batch && queue.isCurrent(batch, "person-b")).toBe(false);
  });

  it("discards queued events on account changes", () => {
    const queue = new ActivitySessionQueue<string>();
    queue.setIdentity("person-a");
    queue.enqueue("a click");
    queue.setIdentity("person-b");
    expect(queue.take(40)).toBeNull();
  });

  it("rejects a taken batch even after the original account signs in again", () => {
    const queue = new ActivitySessionQueue<string>();
    queue.setIdentity("person-a");
    queue.enqueue("a click");
    const batch = queue.take(40);
    queue.setIdentity(null);
    queue.setIdentity("person-a");
    expect(batch && queue.isCurrent(batch, "person-a")).toBe(false);
  });

  it("keeps a batch valid across token refreshes for the same person", () => {
    const queue = new ActivitySessionQueue<string>();
    queue.setIdentity("person-a");
    queue.enqueue("a click");
    const batch = queue.take(40);
    queue.setIdentity("person-a");
    expect(batch && queue.isCurrent(batch, "person-a")).toBe(true);
  });
});
