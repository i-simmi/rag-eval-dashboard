// One Vitest configuration for the whole workspace. Tests live next to the code they test.
// Component tests opt into jsdom with a file-level pragma, so Node tests stay fast.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts", "apps/*/src/**/*.test.tsx"],
    environment: "node",
    passWithNoTests: true,
    testTimeout: 10_000,
  },
});
