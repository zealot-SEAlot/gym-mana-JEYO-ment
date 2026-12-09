// The published copy (KTD13, U17): the filtered, read-only database the gym PC builds from scratch
// at every publish and the hosted service reads. Its tables are defined here, as plain SQL, so the
// gym PC that writes the file and the hosted service that reads it share one definition. It holds
// only what the from-home views need: no staff accounts, sessions, devices, one-time codes, audit
// rows, or payment details ever go in. A member who declined the online backup appears without
// name or contact details (R8), and an erased member doesn't appear at all (R62, U8).

/**
 * The published copy's own schema version, kept in the file's PRAGMA user_version. Raise it by
 * one whenever PUBLISHED_TABLES changes: the hosted service refuses a file with any other version
 * and keeps serving the copy it has, with a stale notice (U17 step 2).
 */
export const PUBLISHED_SCHEMA_VERSION = 3;

/**
 * How a member's door code is locked in the published copy (KTD13, U18). The gym PC works out a
 * key from the member's password with scrypt and a random salt, which is another method and salt
 * than the sign-in hash, and locks the code with AES-256-GCM. The hosted service works out the same
 * key from the password the member types, so only that password opens the code. Shared here so
 * the two sides can't drift apart; each does its own crypto, since the domain package has no Node.
 */
export const DOOR_CODE_WRAP = {
  // About 32 MB of memory and a tenth of a second per try, so guessing passwords from a stolen
  // copy is slow. maxmem is Node's limit for one call, raised from its 32 MB default to fit
  scrypt: { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
  saltBytes: 16,
  keyBytes: 32,
  // AES-GCM's nonce and tag. wrapped_code is base64 of the nonce, the tag, then the locked code
  nonceBytes: 12,
  tagBytes: 16,
} as const;

/** Where the gym PC puts the signed copy in the store, under the publish prefix (KTD13). */
export const PUBLISHED_OBJECT_KEY = "publish/published-copy";

/**
 * The signed file is the 64-byte Ed25519 signature of the database, then the database itself. One
 * object, so the hosted service can never download a new database with an old signature.
 */
export const SIGNATURE_BYTES = 64;

export const PUBLISHED_TABLES = `
-- One row: when the gym PC read its database, the gym's day at that moment, and the owner's idle
-- timeout (R52), which the hosted service uses too. "Last updated" is heartbeat_at (R36)
CREATE TABLE copy_info (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  heartbeat_at TEXT NOT NULL,
  manila_date TEXT NOT NULL,
  session_idle_minutes INTEGER NOT NULL
);

-- The owner's account, for signing in online (KTD13). Staff accounts are never published
CREATE TABLE owner_account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sign_in_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_hash_method TEXT NOT NULL CHECK (password_hash_method IN ('argon2id', 'bcrypt'))
);

-- Every member who isn't erased, with the expiry date replayed on the gym PC (KTD8). Name, phone,
-- and email are empty for a member who declined the online backup (R8). reminders is 1 when the
-- member's newest answer says yes to expiry reminders, which needs the online backup too (U19)
CREATE TABLE members (
  id INTEGER PRIMARY KEY,
  name TEXT,
  phone TEXT,
  email TEXT,
  expires_on TEXT,
  reminders INTEGER NOT NULL CHECK (reminders IN (0, 1))
);

-- The day's totals from the daily report (U11), worked out on the gym PC
CREATE TABLE today_totals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cash_centavos INTEGER NOT NULL,
  e_wallet_centavos INTEGER NOT NULL,
  total_centavos INTEGER NOT NULL,
  membership_income_centavos INTEGER NOT NULL,
  day_pass_income_centavos INTEGER NOT NULL,
  sales_income_centavos INTEGER NOT NULL,
  check_ins INTEGER NOT NULL,
  member_check_ins INTEGER NOT NULL,
  walk_in_check_ins INTEGER NOT NULL
);

-- The day's product and shake sales, one row per product
CREATE TABLE today_sales (
  product_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  total_centavos INTEGER NOT NULL
);

-- Each shelf item's count at the end of the day so far, with its warning when low or out
CREATE TABLE stock (
  product_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  stock_count INTEGER NOT NULL,
  low_stock_level INTEGER NOT NULL,
  warning TEXT CHECK (warning IN ('low_stock', 'out_of_stock'))
);

-- The members expiring soon that day (R12), as the daily report lists them
CREATE TABLE expiring_soon (
  member_id INTEGER PRIMARY KEY REFERENCES members (id),
  expires_on TEXT NOT NULL
);

-- Each member's online login (R37, U18), only while their newest answer keeps the online backup
-- (R8). wrapped_code is their door code locked with a key from their own password (DOOR_CODE_WRAP),
-- so neither this file nor password_hash shows a working code (KTD13)
CREATE TABLE member_logins (
  member_id INTEGER PRIMARY KEY REFERENCES members (id),
  password_hash TEXT NOT NULL,
  password_hash_method TEXT NOT NULL CHECK (password_hash_method IN ('argon2id', 'bcrypt')),
  wrap_salt TEXT NOT NULL,
  wrapped_code TEXT NOT NULL
);

-- The visits and coaching sessions of members with an online login, for their own page (R43).
-- Nobody else's are published: nobody else can sign in to see them
CREATE TABLE visits (
  member_id INTEGER NOT NULL REFERENCES member_logins (member_id),
  checked_in_at TEXT NOT NULL
);
CREATE TABLE coaching_sessions (
  member_id INTEGER NOT NULL REFERENCES member_logins (member_id),
  manila_date TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL
);
`;
