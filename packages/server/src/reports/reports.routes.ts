// The daily report route (R21, R28, U11), mounted at /api/reports.
import express from "express";
import type { Router } from "express";
import { z } from "zod";

import { allow } from "../auth/guard.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { dailyReportWithNames } from "./reports.service.ts";

// ?date=2026-11-24, a Manila date (R55), as the payments route takes it
const dayQuery = z.object({ date: z.iso.date("Enter a date like 2026-11-24") });

/** GET /daily?date=YYYY-MM-DD: that day's report, worked out from the records each time (R61). */
export function reportsRouter(gym: GymDatabase, localOnly: LocalOnlyDatabase): Router {
  const router = express.Router();

  // Owner and staff: staff track walk-in payments with it (R21), and the desk already sees the
  // day's payments (GET /api/payments). Never the door tablet, which never sees money (R42)
  router.get("/daily", allow("owner", "staff"), (request, response) => {
    const query = dayQuery.safeParse(request.query);
    if (!query.success) {
      throw new HttpError(400, "invalid_request", {
        fields: z.flattenError(query.error).fieldErrors,
      });
    }
    response.json(dailyReportWithNames(gym, localOnly, query.data.date));
  });

  return router;
}
