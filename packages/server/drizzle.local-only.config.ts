// How drizzle-kit writes the local-only file's migrations (KTD17, schema session block 8).
// That file holds the personal details of members who declined the online backup, so Litestream
// never copies them. It has the member_details table and, since U8, those members' personal audit
// values (local-only-audit.ts)
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: ["../domain/src/schema/member-details.ts", "../domain/src/schema/local-only-audit.ts"],
  out: "src/db/migrations/local-only",
});
