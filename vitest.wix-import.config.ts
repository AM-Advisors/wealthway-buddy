import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", setupFiles: ["./src/lib/diagnostics-offline.setup.ts"], include: ["src/lib/wix-*.test.ts", "src/lib/funding-status.test.ts", "src/lib/manual-receipt-match.test.ts", "src/lib/manual-receipt-stage.test.ts", "src/lib/investor-onboarding-model.test.ts"] },
});