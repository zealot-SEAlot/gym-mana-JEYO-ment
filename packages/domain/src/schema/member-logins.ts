// A member's online login (R37, KTD13, U18), set by the member at the desk with a one-time code.
// Its own file, apart from members.ts: accounts.ts points at members, so members.ts can't read
// accounts.ts's PASSWORD_HASH_METHODS while the files load.
import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { PASSWORD_HASH_METHODS } from "./accounts.ts";
import { members } from "./members.ts";

// One row per member: a new password from a new desk code replaces it. Erasure deletes it (R62)
export const memberLogins = sqliteTable(
  "member_logins",
  {
    memberId: integer("member_id")
      .primaryKey()
      .references(() => members.id),
    // The sign-in check, made like an owner's or staff password's (KTD5). Published for the
    // hosted service while the member keeps the online backup
    passwordHash: text("password_hash").notNull(),
    passwordHashMethod: text("password_hash_method", { enum: PASSWORD_HASH_METHODS }).notNull(),
    // The key that locks the member's door code in the published copy, worked out from their
    // password with scrypt and this salt: another method and salt than passwordHash, so the hash
    // can't open the code (KTD13). Only the salt is ever published, never the key. Base64 text.
    // The gym PC already holds the code itself, so keeping the key here gives nothing away
    wrapSalt: text("wrap_salt").notNull(),
    wrapKey: text("wrap_key").notNull(),
    // When the member set this password, as UTC text
    setAt: text("set_at").notNull(),
  },
  () => [
    check(
      "member_logins_password_hash_method",
      sql`password_hash_method IN ('argon2id', 'bcrypt')`,
    ),
  ],
);
