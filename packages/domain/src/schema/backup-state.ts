// What the cloud backup remembers (U16, KTD13). One row, made by the first heartbeat, so no row
// means the cloud backup was never set up on this PC
import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const backupState = sqliteTable(
  "backup_state",
  {
    // Always 1, so the table can never hold a second row
    id: integer("id").primaryKey(),
    // UTC text, written every five minutes while the app runs. Litestream copies it with the rest
    // of the file, and U17's publish job copies it into the online copy as "last updated"
    heartbeatAt: text("heartbeat_at").notNull(),
    // UTC text: when the app last saw Litestream finish an upload. Empty until the first one
    replicatedAt: text("replicated_at"),
  },
  () => [check("backup_state_one_row", sql`id = 1`)],
);
