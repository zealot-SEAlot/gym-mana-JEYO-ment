// The hosted service's own database (KTD13, U17 step 5): records that exist only online, such as
// sessions and sign-in limits now and the reminder send log in U19. It is a separate file from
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
