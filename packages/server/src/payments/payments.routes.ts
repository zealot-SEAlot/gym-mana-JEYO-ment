// The payment routes (R27, U6), mounted at /api/payments. There is no route that records a payment
// on its own: every payment pays for a renewal, a day pass, or a sale, and their routes (U7, U9,
// U10) record it together with that, in one transaction (KTD19). The owner's voids come with U12.
import express from "express";
import type { Router } from "express";
import { z } from "zod";

import { allow } from "../auth/guard.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { paymentsOn } from "./payments.service.ts";

// ?date=2026-11-24, a Manila date (R55), like every day-based rule reads
const dayQuery = z.object({ date: z.iso.date("Enter a date like 2026-11-24") });

/** GET /?date=YYYY-MM-DD: that day's payments, with method, reference, and who entered each. */
export function paymentsRouter(gym: GymDatabase): Router {
  const router = express.Router();

  // Owner and staff: the desk checks what it took against the drawer and the GCash and Maya
  // history (R27, R28). Never the door tablet or a signed-out request
  router.get("/", allow("owner", "staff"), (request, response) => {
    const query = dayQuery.safeParse(request.query);
    if (!query.success) {
      // The same answer validateBody gives a wrong body, so a screen shows both the same way
      throw new HttpError(400, "invalid_request", {
        fields: z.flattenError(query.error).fieldErrors,
      });
    }
    response.json(paymentsOn(gym, query.data.date));
  });

  return router;
}
