import { createFileRoute, redirect } from "@tanstack/react-router";

/** The editorial calendar is now part of the one Marketing calendar; old links land there on planned content. */
export const Route = createFileRoute("/_authenticated/marketing_/studio_/calendar")({
  beforeLoad: () => { throw redirect({ to: "/marketing/calendar", search: { show: "plan" }, replace: true }); },
});
