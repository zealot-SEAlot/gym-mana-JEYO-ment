// The power-cut routes (R45, R46, R48, U13), mounted at /api/outage. Owner and staff print the
// member list and type in the paper log; only the owner changes the closing time (R4). Who may go
// how far back is the entry context's job, not the route's: staff 24 hours, the owner any time
// (R48). Voids are U12's corrections screen.
import {
  closingTimeSchema,
  manilaDate,
  paperCheckInSchema,
  paperDayPassSchema,
  paperRenewalSchema,
  paperSaleSchema,
} from "@jeyos/shared";
import type { PaperCheckIn, PaperDayPass, PaperRenewal, PaperSale } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";
import type { z } from "zod";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { validateBody } from "../http/validate.ts";
import { closingTime } from "../reports/reports.service.ts";
import { readSetting, writeSetting } from "../settings/settings.ts";
import {
  backEnterCheckIn,
  backEnterDayPass,
  backEnterRenewal,
  backEnterSale,
  renewalPreview,
} from "./back-entry.service.ts";
import { closingList } from "./closing-list.service.ts";

/**
 * GET /closing-list, GET and PATCH /closing-time, and the paper log: POST /check-ins,
 * POST /renewals/preview, POST /renewals, POST /day-passes, and POST /sales.
 */
export function outageRouter(gym: GymDatabase, localOnly: LocalOnlyDatabase): Router {
  const router = express.Router();

  router.get("/closing-list", allow("owner", "staff"), (_request, response) => {
    const day = manilaDate(new Date());
    response.json({ day, members: closingList(gym, localOnly, day) });
  });

  // Staff read it, so the desk knows when to ask for the list to be printed
  router.get("/closing-time", allow("owner", "staff"), (_request, response) => {
    response.json({ closingTime: readSetting(gym, closingTime) });
  });

  router.patch(
    "/closing-time",
    allow("owner"),
    validateBody(closingTimeSchema),
    (request, response) => {
      const form = request.body as z.infer<typeof closingTimeSchema>;
      writeSetting(gym, closingTime, form.closingTime, signedInAs(request)!.accountId);
      response.json(form);
    },
  );

  // Each paper record: a refusal is stored for the report and answered by the error handler.
  // allow() has already refused a request with no signed-in account
  router.post(
    "/check-ins",
    allow("owner", "staff"),
    validateBody(paperCheckInSchema),
    (request, response) => {
      backEnterCheckIn(gym, signedInAs(request)!, new Date(), request.body as PaperCheckIn);
      response.status(201).end();
    },
  );

  // Saves nothing, so it is never stored as refused
  router.post(
    "/renewals/preview",
    allow("owner", "staff"),
    validateBody(paperRenewalSchema),
    (request, response) => {
      response.json(renewalPreview(gym, request.body as PaperRenewal));
    },
  );

  router.post(
    "/renewals",
    allow("owner", "staff"),
    validateBody(paperRenewalSchema),
    (request, response) => {
      const saved = backEnterRenewal(
        gym,
        signedInAs(request)!,
        new Date(),
        request.body as PaperRenewal,
      );
      response.status(201).json(saved);
    },
  );

  router.post(
    "/day-passes",
    allow("owner", "staff"),
    validateBody(paperDayPassSchema),
    (request, response) => {
      const sold = backEnterDayPass(
        gym,
        signedInAs(request)!,
        new Date(),
        request.body as PaperDayPass,
      );
      response.status(201).json(sold);
    },
  );

  router.post(
    "/sales",
    allow("owner", "staff"),
    validateBody(paperSaleSchema),
    (request, response) => {
      const sold = backEnterSale(gym, signedInAs(request)!, new Date(), request.body as PaperSale);
      response.status(201).json(sold);
    },
  );

  return router;
}
