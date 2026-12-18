/**
 * Plain wording for a work list that is not complete. A list can be short for
 * two different reasons: something failed to load (trying again can help), or
 * more work is waiting than the list shows at once (trying again cannot).
 */
export type PartialResultsInput = {
  partial?: boolean | undefined;
  failedAreas?: string[] | undefined;
  /** How many sources failed to load; unknown when the list does not report it. */
  failedSources?: number | undefined;
  /** How many sources hit their read limit; unknown when the list does not report it. */
  truncatedSources?: number | undefined;
  /** Items found and items shown, when the list reports them. */
  total?: number | undefined;
  shown?: number | undefined;
  /** What the list holds, for example "approvals". */
  noun?: string | undefined;
};

export type PartialResultsMessage = { kind: "failed" | "volume"; text: string };

const NOT_COMPLETE = "This list is not complete, so don't treat it as all clear.";

export function partialResultsMessage(i: PartialResultsInput): PartialResultsMessage | null {
  if (!i.partial) return null;
  const noun = i.noun ?? "items";
  const failedAreas = i.failedAreas ?? [];
  const capped = i.total != null && i.shown != null && i.total > i.shown;
  const overLimit = (i.truncatedSources ?? 0) > 0;
  // Without a failure count, anything not explained by volume is treated as a failure.
  const failed = i.failedSources != null ? i.failedSources > 0 || failedAreas.length > 0 : failedAreas.length > 0 || !(capped || overLimit);

  const volume = capped
    ? `Showing the ${i.shown} longest-waiting of ${overLimit ? "at least " : ""}${i.total} ${noun}. The rest appear here as these are cleared.`
    : overLimit
      ? `More ${noun} are waiting than this list can show at once.`
      : "";

  if (failed) {
    const where = failedAreas.length ? ` (couldn't load: ${failedAreas.join(", ")})` : "";
    return { kind: "failed", text: `Some work could not be loaded${where}. ${volume ? `${volume} ` : ""}${NOT_COMPLETE} Try again shortly.` };
  }
  return { kind: "volume", text: `${volume} ${NOT_COMPLETE}` };
}
