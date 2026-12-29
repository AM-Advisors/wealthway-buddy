/**
 * When the investor questionnaire quietly saves unfinished answers, so leaving the page or being
 * signed out after 15 minutes never loses typing. Saving is never submitting: nothing is signed.
 */
export const AUTOSAVE_DELAY_MS = 4000;

export function autosaveDue(input: { done: boolean; locked: boolean; changed: boolean; answersKey: string; lastSavedKey: string; busy: boolean }): boolean {
  // A submitted questionnaire only changes through its own "Sign and save changes" button.
  if (input.done || input.locked || input.busy) return false;
  return input.changed && input.answersKey !== input.lastSavedKey;
}

/** Labels of the required answers still empty on the page, so a waiting Next button always says why. */
export function stillNeededLabels(questions: { key: string; label: string; required?: boolean; satisfiedBy?: unknown }[], answers: Record<string, string>): string[] {
  return questions.filter((q) => q.required && !q.satisfiedBy && !String(answers[q.key] ?? "").trim()).map((q) => q.label);
}
