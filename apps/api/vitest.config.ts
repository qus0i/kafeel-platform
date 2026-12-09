import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Integration tests share one database; run files one at a time.
    fileParallelism: false,
    globalSetup: ["./src/test/global-setup.ts"],
  },
});
