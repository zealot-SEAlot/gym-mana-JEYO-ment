// The owner's corrections routes (R41, U12), mounted at /api/corrections. Every route is the
// owner's alone (R4): staff can't void a sale to hide missing cash, so the permission matrix
// refuses them before any of this runs (KTD6).
import { correctPaymentSchema, voidSchema } from "@jeyos/shared";
import type { CorrectPayment, VoidForm } from "@jeyos/shared";
import express from "express";
import type { Request, Router } from "express";
import { z } from "zod";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { correctPayment } from "../payments/payments.service.ts";
import { correctionRecords, VOIDS } from "./corrections.service.ts";

// ?date=2026-11-24, a Manila date (R55), as the daily report takes it
const dayQuery = z.object({ date: z.iso.date("Enter a date like 2026-11-24") });

// The :id in the path; anything that isn't a whole number is no record at all
function idFrom(request: Request): number | null {
  const id = Number(request.params.id);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * GET /?date= (that day's records by type), POST /<records>/:id/void for each kind in VOIDS, and
 * PATCH /payments/:id to correct a payment's method and reference number.
 */
export function correctionsRouter(gym: GymDatabase, localOnly: LocalOnlyDatabase): Router {
  const router = express.Router();

  router.get("/", allow("owner"), (request, response) => {
    const query = dayQuery.safeParse(request.query);
    if (!query.success) {
      throw new HttpError(400, "invalid_request", {
        fields: z.flattenError(query.error).fieldErrors,
      });
    }
    response.json(correctionRecords(gym, localOnly, query.data.date));
  });

  // One void route per kind of record, each calling that record's own void (KTD19)
  for (const [records, voidRecord] of Object.entries(VOIDS)) {
    router.post(
      `/${records}/:id/void`,
      allow("owner"),
      validateBody(voidSchema),
      (request, response) => {
        const id = idFrom(request);
        const { reason } = request.body as VoidForm;
        const result =
          id === null ? "not_found" : voidRecord(gym, id, signedInAs(request)!, reason, new Date());
        if (result === "already_voided") {
          throw new HttpError(409, result);
        }
        if (result !== "voided") {
          throw new HttpError(404, result);
        }
        response.status(204).end();
      },
    );
  }

  router.patch(
    "/payments/:id",
    allow("owner"),
    validateBody(correctPaymentSchema),
    (request, response) => {
      const id = idFrom(request);
      const { reason, ...payment } = request.body as CorrectPayment;
      const result =
        id === null
          ? "payment_not_found"
          : correctPayment(gym, id, signedInAs(request)!, payment, reason);
      if (result === "already_voided") {
        throw new HttpError(409, result);
      }
      if (result === "payment_not_found") {
        throw new HttpError(404, result);
      }
      response.status(204).end();
    },
  );

  return router;
}
