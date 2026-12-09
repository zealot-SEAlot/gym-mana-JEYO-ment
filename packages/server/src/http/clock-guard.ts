// The clock guard (KTD7, R56). The triggers in migration 0001_triggers refuse a new record typed in
// earlier than the latest saved one, with the error 'clock_behind', which errors.ts turns into
// 409 for the fix-the-clock screen. Reads keep working. This file holds the owner's way out.
import { systemState } from "@jeyos/domain";
import { eq } from "drizzle-orm";
import express from "express";
import type { Router } from "express";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "./errors.ts";

/**
 * The owner confirms the PC's clock reads the right time. From then on the guard compares new
 * records with now, not with the record that tripped it, which the wrong clock dated in the future.
 * Only the owner may call this, through clockRouter below.
 */
export function confirmClock(db: GymDatabase, accountId: number, now: Date): void {
  const confirmedAt = now.toISOString();
  db.update(systemState)
    .set({
      latestEnteredAt: confirmedAt,
      clockConfirmedAt: confirmedAt,
      clockConfirmedByAccountId: accountId,
    })
    .where(eq(systemState.id, 1))
    .run();
}

/** What the owner's Clock screen shows: the PC's time now, and the latest saved record's. */
export interface ClockState {
  now: string;
  latestEnteredAt: string | null;
  // True while the guard is refusing new records: the PC's clock reads earlier than the latest one
  behind: boolean;
  confirmedAt: string | null;
}

export function clockState(db: GymDatabase, now: Date): ClockState {
  const state = db.select().from(systemState).where(eq(systemState.id, 1)).get();
  const latestEnteredAt = state?.latestEnteredAt ?? null;
  const nowText = now.toISOString();
  return {
    now: nowText,
    latestEnteredAt,
    // Both are UTC text in the same format, so comparing the text compares the times
    behind: latestEnteredAt !== null && nowText < latestEnteredAt,
    confirmedAt: state?.clockConfirmedAt ?? null,
  };
}

/**
 * The owner's way out of the clock guard (KTD7, R56). The owner first sets the PC's date and time
 * in Windows, then confirms here. Who confirmed and when stays in system_state.
 */
export function clockRouter(db: GymDatabase): Router {
  const router = express.Router();

  router.get("/", allow("owner"), (_request, response) => {
    response.json(clockState(db, new Date()));
  });

  router.post("/confirm", allow("owner"), (request, response) => {
    // allow("owner") already refused anyone else, so there is always an account here
    const owner = signedInAs(request);
    if (owner === null) {
      throw new HttpError(401, "signed_out");
    }
    const now = new Date();
    confirmClock(db, owner.accountId, now);
    response.json(clockState(db, now));
  });

  return router;
}
