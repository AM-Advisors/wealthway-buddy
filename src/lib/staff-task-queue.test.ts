import { describe, expect, it } from "vitest";
import { actionableStaffTask, closedStaffTask, importedStaffReference, testStaffTask } from "@/lib/staff-task-queue";

const open = { title: "Review investor details", status: "open", source: "workflow" };

describe("staff task queue hygiene", () => {
  it("keeps a genuinely open workflow task", () => {
    expect(actionableStaffTask({ ...open, sourceOpen: true })).toBe(true);
  });

  it("removes a task whose source request is no longer pending", () => {
    expect(closedStaffTask({ status: "open", sourceOpen: false })).toBe(true);
    expect(actionableStaffTask({ ...open, sourceOpen: false })).toBe(false);
  });

  it("keeps imported notices out of active work without deleting them", () => {
    const imported = { ...open, source: "hubspot" };
    expect(importedStaffReference(imported)).toBe(true);
    expect(actionableStaffTask(imported)).toBe(false);
  });

  it("makes an imported item active when it has an owner", () => {
    expect(actionableStaffTask({ ...open, source: "hubspot", assignee_user_id: "staff-1" })).toBe(true);
  });

  it("makes an imported item active when it has a due date", () => {
    expect(actionableStaffTask({ ...open, source: "hubspot", due_date: "2026-12-10" })).toBe(true);
  });

  it("excludes QA fixtures from real work", () => {
    expect(testStaffTask({ title: "[QA] Investor KYC incomplete" })).toBe(true);
    expect(actionableStaffTask({ ...open, title: "[QA] Investor KYC incomplete" })).toBe(false);
    expect(actionableStaffTask({ ...open, isTestDemo: true })).toBe(false);
  });
});
