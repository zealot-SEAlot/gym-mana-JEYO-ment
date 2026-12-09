import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Each folder in packages/ is its own test project, named from its package.json
    projects: ["packages/*"],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.{ts,tsx}"],
      // Entry files only start the program; the end-to-end test (U22) covers the server and the
      // client, the update runbook's rollback drill covers the release command (U20), and the
      // restore drill in ops/BACKUP-RESTORE.md covers the restore command (U16)
      exclude: [
        "packages/server/src/index.ts",
        "packages/server/src/release/release-command.ts",
        "packages/server/src/backup/restore-command.ts",
        "packages/client/src/main.tsx",
        "packages/online/src/index.ts",
      ],
      reporter: ["text", "html"],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
