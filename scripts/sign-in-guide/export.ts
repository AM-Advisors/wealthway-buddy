import {
  INITIAL_SIGN_IN_SETUP_GUIDE,
  RETURNING_SIGN_IN_GUIDE,
  SIGN_IN_GUIDES,
  SUPPORT_EMAIL,
} from "@/lib/sign-in-guide-content";
await Bun.write("/tmp/sig/content.json", JSON.stringify({
  guides: SIGN_IN_GUIDES,
  securityGuides: {
    initial: INITIAL_SIGN_IN_SETUP_GUIDE,
    returning: RETURNING_SIGN_IN_GUIDE,
  },
  support: SUPPORT_EMAIL,
}, null, 1));
