// The approval routes (R65, R66, U24), mounted at /api/approvals. The door tablet may send a
// day-pass request and read only its own answer (R42); owner and staff answer it at the desk.
import { dayPassRequestSchema, rejectRequestSchema } from "@jeyos/shared";
import express from "express";
import type { Request, Router } from "express";
import { renderSVG } from "uqr";
import { z } from "zod";

import { pairedDeviceOf } from "../auth/devices.ts";
import { allow } from "../auth/guard.ts";
import { takeTry } from "../auth/rate-limit.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase } from "../db/client.ts";
import { notifyDeskFeeds } from "../events/desk-feed.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { PHOTO_MAX_BYTES, preparePhoto } from "../members/photos.ts";
import { RECEIPT_SIDE, receiptsFolder } from "../payments/receipts.ts";
import { dayPassPrice } from "../plans/plans.service.ts";
import { readSetting } from "../settings/settings.ts";
import {
  answerFor,
  approveRequest,
  passTokenFor,
  rejectRequest,
  requestDayPass,
  requestReceipt,
  waitingRequests,
} from "./approvals.service.ts";

// Per tablet: more than a busy door sends, few enough that nobody can flood the desk's list or
// test reference numbers one after another (KTD5)
const REQUEST_LIMIT = { maxTries: 20, windowMs: 15 * 60_000 };

// The photo, plus room for the two short fields and the form's own separators
const FORM_MAX_BYTES = PHOTO_MAX_BYTES + 10_000;

/** The :id in the path. One that isn't a number can't be a request, so it gets the same 404. */
function idOf(request: Request): number {
  const id = Number(request.params.id);
  if (!Number.isSafeInteger(id)) {
    throw new HttpError(404, "request_not_found");
  }
  return id;
}

/** The fields and photo of a form the tablet sent. Node reads the form format itself. */
async function formOf(request: Request): Promise<FormData> {
  try {
    return await new Response(new Uint8Array(request.body as Buffer), {
      headers: { "Content-Type": request.get("Content-Type") ?? "" },
    }).formData();
  } catch {
    throw new HttpError(400, "bad_request");
  }
}

export function approvalsRouter(gym: GymDatabase, photosDir: string): Router {
  const router = express.Router();

  // The one price the tablet may know, to tell the walk-in what to send (R42, R65)
  router.get("/day-passes/price", allow("door"), (_request, response) => {
    response.json({ priceCentavos: readSetting(gym, dayPassPrice) });
  });

  router.post(
    "/day-passes",
    allow("door"),
    express.raw({ type: "multipart/form-data", limit: FORM_MAX_BYTES }),
    async (request, response) => {
      const { deviceId } = pairedDeviceOf(request)!;
      const waitSeconds = takeTry(gym, `day-pass-request:${deviceId}`, new Date(), REQUEST_LIMIT);
      if (waitSeconds > 0) {
        response.set("Retry-After", String(waitSeconds));
        throw new HttpError(429, "too_many_tries");
      }
      const form = await formOf(request);
      const parsed = dayPassRequestSchema.safeParse({
        method: form.get("method"),
        referenceNumber: form.get("referenceNumber"),
      });
      if (!parsed.success) {
        throw new HttpError(400, "invalid_request", {
          fields: z.flattenError(parsed.error).fieldErrors,
        });
      }
      const photo = form.get("photo");
      const jpeg =
        photo instanceof Blob
          ? await preparePhoto(Buffer.from(await photo.arrayBuffer()), RECEIPT_SIDE)
          : null;
      if (jpeg === null) {
        throw new HttpError(415, "not_a_photo");
      }
      const id = requestDayPass(gym, photosDir, deviceId, parsed.data, jpeg, new Date());
      notifyDeskFeeds();
      response.status(201).json({ id });
    },
  );

  // The tablet asks this every few seconds while its request waits
  router.get("/day-passes/:id", allow("door"), (request, response) => {
    const answer = answerFor(gym, idOf(request), pairedDeviceOf(request)!.deviceId, new Date());
    if (answer === null) {
      throw new HttpError(404, "request_not_found");
    }
    response.json(answer);
  });

  // The pass, as a picture, only for the tablet that asked for it
  router.get("/day-passes/:id/qr.svg", allow("door"), (request, response) => {
    const token = passTokenFor(gym, idOf(request), pairedDeviceOf(request)!.deviceId);
    if (token === null) {
      throw new HttpError(404, "request_not_found");
    }
    response.type("image/svg+xml").send(renderSVG(token, { ecc: "M" }));
  });

  router.get("/", allow("owner", "staff"), (_request, response) => {
    response.json(waitingRequests(gym, new Date()));
  });

  // Shows a customer's name and phone number, so never the tablet (R42)
  router.get("/:id/receipt", allow("owner", "staff"), (request, response, next) => {
    const name = requestReceipt(gym, idOf(request));
    if (name === null) {
      throw new HttpError(404, "receipt_not_found");
    }
    response.type("image/jpeg").sendFile(name, { root: receiptsFolder(photosDir) }, (error) => {
      if (error !== undefined) {
        next(response.headersSent ? error : new HttpError(404, "receipt_not_found"));
      }
    });
  });

  router.post("/:id/approve", allow("owner", "staff"), (request, response) => {
    approveRequest(gym, idOf(request), signedInAs(request)!, new Date());
    notifyDeskFeeds();
    response.status(204).end();
  });

  router.post(
    "/:id/reject",
    allow("owner", "staff"),
    validateBody(rejectRequestSchema),
    (request, response) => {
      const { reason } = request.body as z.infer<typeof rejectRequestSchema>;
      rejectRequest(gym, idOf(request), signedInAs(request)!, reason, new Date());
      notifyDeskFeeds();
      response.status(204).end();
    },
  );

  return router;
}
