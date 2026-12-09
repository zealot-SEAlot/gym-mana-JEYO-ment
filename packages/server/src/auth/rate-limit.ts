// Stored limits on guessing (KTD5, U3 plan step 2): five tries per 15 minutes for each sign-in
// name and code, and a per-minute limit on each door tablet's scans (U5). The counts live in the
// rate_limits table, so restarting the server doesn't hand out fresh tries.
import { rateLimits } from "@jeyos/domain";
import { and, eq, lte, sql } from "drizzle-orm";

import type { GymDatabase } from "../db/client.ts";

/** How many tries a key gets in one window. */
export interface Limit {
  maxTries: number;
  windowMs: number;
}

// For guessing a password or a code. The longest window any key has, so ending these ends them all
const GUESSES: Limit = { maxTries: 5, windowMs: 15 * 60_000 };

/**
 * The seconds key must still wait, or 0 to go ahead, without using up a try. Only for an answer
 * checked at once with no waiting, like a code's SHA-256 lookup: the caller then counts a wrong
 * answer with takeTry before anything else can run (member-login.ts).
 */
export function secondsToWait(db: GymDatabase, key: string, now: Date, limit = GUESSES): number {
  // Forget windows that have ended: every key's after the longest window, and this key's after
  // its own. This also stops made-up sign-in names from piling up rows
  const cutoff = (windowMs: number) => new Date(now.getTime() - windowMs).toISOString();
  db.delete(rateLimits)
    .where(lte(rateLimits.windowStartedAt, cutoff(GUESSES.windowMs)))
    .run();
  db.delete(rateLimits)
    .where(and(eq(rateLimits.key, key), lte(rateLimits.windowStartedAt, cutoff(limit.windowMs))))
    .run();

  const row = db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  if (row !== undefined && row.failedAttempts >= limit.maxTries) {
    const windowEnds = Date.parse(row.windowStartedAt) + limit.windowMs;
    return Math.ceil((windowEnds - now.getTime()) / 1000);
  }
  return 0;
}

/**
 * Uses up one try for key, like "sign-in:lee", and returns 0 to go ahead, or the seconds to wait.
 * The try is counted before the password is checked, not after: checking takes a moment, and
 * ten guesses sent at once would otherwise all pass before the first failure was saved.
 * Call clearTries after a correct answer, so only wrong answers stay counted.
 */
export function takeTry(db: GymDatabase, key: string, now: Date, limit = GUESSES): number {
  const wait = secondsToWait(db, key, now, limit);
  if (wait > 0) {
    return wait;
  }

  // The first try starts the window; later ones add to it without moving it
  db.insert(rateLimits)
    .values({ key, failedAttempts: 1, windowStartedAt: now.toISOString() })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: { failedAttempts: sql`${rateLimits.failedAttempts} + 1` },
    })
    .run();
  return 0;
}

/** After a correct answer: the tries so far no longer count against key. */
export function clearTries(db: GymDatabase, key: string): void {
  db.delete(rateLimits).where(eq(rateLimits.key, key)).run();
}
