import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { MkPage, mkHead } from "@/components/marketing-ui";
import { LinkedInPersonal } from "@/components/marketing/linkedin-personal";

export const Route = createFileRoute("/_authenticated/marketing_/linkedin")({
  head: mkHead("LinkedIn accounts", "Connect a personal LinkedIn profile and manage who may draft, schedule and publish on it."),
  component: Page,
});

function Page() {
  return (
    <MkPage title="LinkedIn profiles" intro="Connect a personal profile and decide who may use it. Only the profile owner can connect it or change who has access."
      actions={<Button variant="outline" asChild><Link to="/marketing/posts" search={{ profile: "personal" }}>Write a personal post</Link></Button>}>
      <LinkedInPersonal view="accounts" />
    </MkPage>
  );
}
