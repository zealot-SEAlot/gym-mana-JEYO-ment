// The day-pass routes (R19, U9), mounted at /api/day-passes, for owner and staff at the desk. The
// door tablet never sees money or sells passes (R42); it only scans them (checkin.routes.ts). Voids
// and after-outage entries have no route here: U12 and U13 call the service (KTD19).
import { paymentSchema } from "@jeyos/shared";
import type { Payment } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";
import { renderSVG } from "uqr";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { dayPassToken, sellDayPass } from "./daypass.service.ts";

/**
 * POST / sells a pass; GET /:id/qr.svg is its QR. The desk reads the price to tell the walk-in
 * from U7's GET /api/plans/day-pass-price, where the owner also changes it.
 */
export function dayPassesRouter(gym: GymDatabase): Router {
  const router = express.Router();

  // The body is only how the walk-in paid (paymentSchema): the server takes the price from the
  // owner's setting, so staff can't charge a different amount (R4). A refusal from the payment
  // (reference_on_file, the R48 window) is thrown and answered by the error handler
  router.post("/", allow("owner", "staff"), validateBody(paymentSchema), (request, response) => {
    const context = normalEntry(signedInAs(request)!, new Date());
    response.status(201).json(sellDayPass(gym, request.body as Payment, context));
  });

  // The slip's QR code as a picture (R19), drawn like a member card's (members.routes.ts). The
  // token itself never reaches the screen's script, only this picture of it
  router.get("/:id/qr.svg", allow("owner", "staff"), (request, response) => {
    const id = Number(request.params.id);
    const token = Number.isSafeInteger(id) ? dayPassToken(gym, id) : null;
    if (token === null) {
      throw new HttpError(404, "day_pass_not_found");
    }
    response.type("image/svg+xml").send(renderSVG(token, { ecc: "M" }));
  });

  return router;
}
