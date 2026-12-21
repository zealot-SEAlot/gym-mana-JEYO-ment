// The payment routes (R27, U6), mounted at /api/payments. There is no route that records a payment
// on its own: every payment pays for a renewal, a day pass, or a sale, and their routes (U7, U9,
// U10) record it together with that, in one transaction (KTD19). The owner's voids come with U12.
// The receipt photo routes (R64) come with U23.
import { paymentsOn } from "@jeyos/domain";
import { receiptRetentionSchema } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";
import { z } from "zod";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { PHOTO_MAX_BYTES, preparePhoto } from "../members/photos.ts";
import { readSetting, writeSetting } from "../settings/settings.ts";
import { RECEIPT_SIDE, receiptPath, receiptRetentionDays, saveReceipt } from "./receipts.ts";

// ?date=2026-11-24, a Manila date (R55), like every day-based rule reads
const dayQuery = z.object({ date: z.iso.date("Enter a date like 2026-11-24") });

/**
 * GET /?date=YYYY-MM-DD: that day's payments, with method, reference, and who entered each.
 * POST /:id/receipt and GET /:id/receipt: a GCash or Maya payment's receipt photo (R64).
 * GET and PATCH /receipt-retention: how many days those photos are kept.
 * photosDir is config.photosDir; receipts live in its receipts folder (receipts.ts).
 */
export function paymentsRouter(gym: GymDatabase, photosDir: string): Router {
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

  // The same upload as a member photo (members.routes.ts): the picture's own bytes are the body,
  // so there is no file name to trust, and the bytes decide what it is, not the header. A
  // payment that has a receipt gets the new one, with a `correct` audit row (saveReceipt)
  router.post(
    "/:id/receipt",
    allow("owner", "staff"),
    express.raw({ type: () => true, limit: PHOTO_MAX_BYTES }),
    async (request, response) => {
      const id = Number(request.params.id);
      // A JSON body was already read by express.json(), so it arrives here as an object
      const jpeg = Buffer.isBuffer(request.body)
        ? await preparePhoto(request.body, RECEIPT_SIDE)
        : null;
      if (jpeg === null) {
        throw new HttpError(415, "not_a_photo");
      }
      const result = Number.isSafeInteger(id)
        ? saveReceipt(gym, photosDir, id, jpeg, signedInAs(request)!)
        : "payment_not_found";
      if (result === "payment_not_found") {
        throw new HttpError(404, result);
      }
      // A cash or voided payment exists but can't take a receipt: the screen shows why
      if (result !== "saved") {
        throw new HttpError(409, result);
      }
      response.status(204).end();
    },
  );

  // Owner and staff only, so nobody on the gym Wi-Fi can fetch a customer's name and phone
  // number by guessing a URL (KTD6). The door tablet never sees a receipt (R42)
  router.get("/:id/receipt", allow("owner", "staff"), (request, response, next) => {
    const id = Number(request.params.id);
    const path = Number.isSafeInteger(id) ? receiptPath(gym, photosDir, id) : null;
    if (path === null) {
      throw new HttpError(404, "receipt_not_found");
    }
    response.type("image/jpeg").sendFile(path, (error) => {
      // The row names a file that is gone, after a power cut (receipts.ts): the same as none
      if (error !== undefined) {
        next(response.headersSent ? error : new HttpError(404, "receipt_not_found"));
      }
    });
  });

  // The owner's alone: a smaller number deletes photos for good at the next hourly run
  router.get("/receipt-retention", allow("owner"), (_request, response) => {
    response.json({ days: readSetting(gym, receiptRetentionDays) });
  });

  router.patch(
    "/receipt-retention",
    allow("owner"),
    validateBody(receiptRetentionSchema),
    (request, response) => {
      const form = request.body as z.infer<typeof receiptRetentionSchema>;
      writeSetting(gym, receiptRetentionDays, form.days, signedInAs(request)!.accountId);
      response.json(form);
    },
  );

  return router;
}
