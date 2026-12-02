/** Browser-safe rules that keep the staff task list tied to actionable source work. */

export type StaffTaskQueueFacts = {
  title: string;
  status: string;
  source?: string | null;
  assignee_user_id?: string | null;
  due_date?: string | null;
  next_action?: string | null;
  sourceOpen?: boolean | null;
  isTestDemo?: boolean | null;
};

export function closedStaffTask(task: Pick<StaffTaskQueueFacts, "status" | "sourceOpen">): boolean {
  return ["done", "cancelled"].includes(task.status) || task.sourceOpen === false;
}

/** Imported email and ticket history stays available, but is not active work until someone owns or schedules it. */
export function importedStaffReference(task: Pick<StaffTaskQueueFacts, "source" | "assignee_user_id" | "due_date" | "next_action">): boolean {
  return task.source === "hubspot" && !task.assignee_user_id && !task.due_date && !task.next_action?.trim();
}

export function testStaffTask(task: Pick<StaffTaskQueueFacts, "title" | "isTestDemo">): boolean {
  return Boolean(task.isTestDemo) || /^\s*\[QA\]/i.test(task.title);
}

/** Active lists exclude history, test fixtures and unowned imported reference material. */
export function actionableStaffTask(task: StaffTaskQueueFacts): boolean {
  return !closedStaffTask(task) && !testStaffTask(task) && !importedStaffReference(task);
}
