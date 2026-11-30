// The local-only file's own personal audit values (R59, R62, KTD9, KTD13). Built in U8.
// A member who declined the online backup has their old and new phone, email, name, and photo
// kept here instead of in the gym database's audit_personal_values, which Litestream copies
// online. The audit_log row itself, with who and when but no values, stays in the gym database.
// Not in index.ts: the gym's table of the same name is there, and drizzle-kit reads index.ts for
// the gym database. The local-only file's config reads this file and member-details.ts
import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Same columns as the gym table, with no foreign keys: the local-only file has no audit_log or
// members table, so auditLogId names a row in the gym database
export const localAuditPersonalValues = sqliteTable(
  "audit_personal_values",
  {
    id: integer("id").primaryKey(),
    auditLogId: integer("audit_log_id").notNull(),
    memberId: integer("member_id").notNull(),
    field: text("field").notNull(),
    before: text("before"),
    after: text("after"),
    redacted: integer("redacted", { mode: "boolean" }).notNull().default(false),
  },
  () => [
    check(
      "audit_personal_values_redacted_blank",
      sql`redacted = 0 OR (before IS NULL AND after IS NULL)`,
    ),
  ],
);
