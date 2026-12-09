// The hosted service's own database (KTD13, U17 step 5): records that exist only online, such as
// sessions, sign-in limits, and the reminder send log (U19). It is a separate file from
// the published copy, so swapping in a new copy never touches it.
import Database from "better-sqlite3";

// Each step brings the file up one version, kept in PRAGMA user_version. Once the service is
// live, steps are only ever added at the end, never changed, like the gym PC's migrations (KTD17)
const STEPS = [
  `
  -- One row per signed-in browser. The cookie holds a random token; only its SHA-256 hash is
  -- stored (KTD5). password_fingerprint is the SHA-256 of the owner's password hash at sign-in:
  -- a newer copy with another hash ends the session (KTD13)
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
    csrf_token TEXT NOT NULL,
    password_fingerprint TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_active_at TEXT NOT NULL
  );
  -- Wrong guesses per sign-in name, so a restart doesn't hand out fresh tries (KTD5)
  CREATE TABLE rate_limits (
    key TEXT PRIMARY KEY,
    failed_attempts INTEGER NOT NULL CHECK (failed_attempts > 0),
    window_started_at TEXT NOT NULL
  );
  -- The heartbeat of the newest copy ever swapped in. Only a strictly newer copy is accepted, so
  -- an old copy the gym PC really signed can't be replayed, even after a restart (KTD13)
  CREATE TABLE accepted_copy (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    heartbeat_at TEXT NOT NULL
  );
  `,
  `
  -- U18: a member's session names the member; the owner's leaves it empty. For a member,
  -- password_fingerprint covers their password hash and their locked door code, so a new
  -- password or a replaced card ends the session. Their door code itself is never stored here:
  -- it lives only in the service's memory for the session (KTD13)
  ALTER TABLE sessions ADD COLUMN member_id INTEGER;
  `,
  `
  -- U19: one row per expiry reminder sent, so none goes out twice. Kept per last active day, so a
  -- renewal's new date gets reminders of its own. A member the newest copy no longer has, because
  -- the gym PC erased them, loses their rows at the swap (U8)
  CREATE TABLE reminder_sends (
    member_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('before', 'expired')),
    expires_on TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    PRIMARY KEY (member_id, kind, expires_on)
  );
  `,
];

/** Opens the service's own database, with the gym PC's settings (KTD2), and brings it up to date. */
export function openOnlineDatabase(filePath: string): Database.Database {
  const db = new Database(filePath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = FULL");
  db.pragma("foreign_keys = ON");
  db.pragma("secure_delete = ON");
  db.pragma("busy_timeout = 5000");

  const version = db.pragma("user_version", { simple: true }) as number;
  if (version > STEPS.length) {
    db.close();
    throw new Error(
      `${filePath} has version ${version}, newer than this release's ${STEPS.length}. Deploy the newer release`,
    );
  }
  db.transaction(() => {
    for (const [index, step] of STEPS.entries()) {
      if (index >= version) {
        db.exec(step);
      }
    }
    db.pragma(`user_version = ${STEPS.length}`);
  })();
  return db;
}
