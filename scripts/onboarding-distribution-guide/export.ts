import { ONBOARDING_DISTRIBUTION_GUIDE as g, ONBOARDING_DISTRIBUTION_GUIDE_DOWNLOAD } from "@/lib/onboarding-distribution-guide-content";
import { SUPPORT_EMAIL } from "@/lib/sign-in-guide-content";
const keys = g.groups.flatMap((x) => x.steps.flatMap((s) => (s.shot ? [s.shot] : [])));
const shots = Object.fromEntries(keys.map((k) => [k, `/tmp/odg/shots/${k}.jpg`]));
await Bun.write("/tmp/odg/content.json", JSON.stringify({ guides: { guide: g }, shots, support: SUPPORT_EMAIL, outputs: [["guide", ONBOARDING_DISTRIBUTION_GUIDE_DOWNLOAD.filename, "Onboarding items and distributions"]] }, null, 1));
