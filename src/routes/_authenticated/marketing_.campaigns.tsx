import { createFileRoute, redirect } from "@tanstack/react-router";

/** Campaigns are planned on the one Marketing calendar; old links open its campaign list. */
export const Route = createFileRoute("/_authenticated/marketing_/campaigns")({
  beforeLoad: () => { throw redirect({ to: "/marketing/calendar", search: { show: "campaigns", panel: "campaigns" }, replace: true }); },
});
