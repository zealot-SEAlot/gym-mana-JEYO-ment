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
export const PUBLISHED_SCHEMA_VERSION = 1;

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
-- and email are empty for a member who declined the online backup (R8)
CREATE TABLE members (
  id INTEGER PRIMARY KEY,
  name TEXT,
  phone TEXT,
  email TEXT,
  expires_on TEXT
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
`;
