import { partialResultsMessage, type PartialResultsInput } from "@/lib/partial-results";

/** Shown whenever a list may be missing work, saying whether a source failed or the list is simply full. */
export function PartialResultsNotice(props: PartialResultsInput) {
  const m = partialResultsMessage(props);
  if (!m) return null;
  return (
    <p role="status" className={`rounded-md border px-3 py-2 text-sm ${m.kind === "failed" ? "border-destructive/40 bg-destructive/5" : "border-border bg-muted"}`}>
      {m.text}
    </p>
  );
}
