// The check-in routes (R14, R16, R54, U5), mounted at /api/check-ins. The scan route is the only
// one the paired door tablet may call (R42); the desk's check-in and override are for owner and
// staff. Voids and after-outage entries have no route here: U12 and U13 call the service (KTD19).
import { deskCheckInSchema, overrideSchema, scanSchema } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";
import type { z } from "zod";

import { pairedDeviceOf } from "../auth/devices.ts";
import { allow } from "../auth/guard.ts";
import { takeTry } from "../auth/rate-limit.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { notifyDeskFeeds } from "../events/desk-feed.ts";
import { validateBody } from "../http/validate.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { checkInAtDesk, overrideRejection, scanAtDoor } from "./checkin.service.ts";

// Each tablet may send 30 scans a minute (KTD5): far more than people walk through a door, and
// counted whether or not they are accepted, so nobody can try code after code from the tablet
// ponytail: one limit for every gym; raise it if a busy door ever sees too_many_tries
const SCAN_LIMIT = { maxTries: 30, windowMs: 60_000 };

// What each refusal answers. 404 for something that isn't there, 409 for a rule that says no
const REFUSAL_STATUS: Record<string, number> = {
  member_not_found: 404,
  rejection_not_found: 404,
};

/** POST /scan for the door tablet; POST / and POST /overrides for the desk. */
export function checkInsRouter(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  photosDir: string,
): Router {
  const router = express.Router();

  // A refused scan is still a 200: the door shows the reason, and the desk sees it in the feed
  router.post("/scan", allow("door"), validateBody(scanSchema), async (request, response) => {
    // allow("door") above has already refused a request from anything but a paired tablet
    const { deviceId } = pairedDeviceOf(request)!;
    const now = new Date();
    const waitSeconds = takeTry(gym, `scan:${deviceId}`, now, SCAN_LIMIT);
    if (waitSeconds > 0) {
      response.set("Retry-After", String(waitSeconds));
      throw new HttpError(429, "too_many_tries");
    }
    const { scannedValue } = request.body as z.infer<typeof scanSchema>;
    const { result } = await scanAtDoor(
      gym,
      localOnly,
      photosDir,
      // The connection's own address, never a forwarded header, which the sender can make up (KTD5)
      { deviceId, scannedValue, address: request.socket.remoteAddress ?? null },
      now,
    );
    // After the transaction, so every open desk feed reads the saved scan (KTD10)
    notifyDeskFeeds();
    response.json(result);
  });

  router.post(
    "/",
    allow("owner", "staff"),
    validateBody(deskCheckInSchema),
    (request, response) => {
      const { memberId } = request.body as z.infer<typeof deskCheckInSchema>;
      const context = normalEntry(signedInAs(request)!, new Date());
      const result = checkInAtDesk(gym, memberId, context);
      if (result !== "checked_in") {
        throw new HttpError(REFUSAL_STATUS[result] ?? 409, result);
      }
      response.status(201).end();
    },
  );

  router.post(
    "/overrides",
    allow("owner", "staff"),
    validateBody(overrideSchema),
    (request, response) => {
      const { rejectionId } = request.body as z.infer<typeof overrideSchema>;
      const result = overrideRejection(gym, rejectionId, signedInAs(request)!, new Date());
      if (result !== "checked_in") {
        throw new HttpError(REFUSAL_STATUS[result] ?? 409, result);
      }
      response.status(201).end();
    },
  );

  return router;
}
