// The desk's member routes (R8, R9, R59, R62, U4, U8), mounted at /api/members. Owner and staff
// both register and edit members; nobody else may see member data, so the door tablet and
// signed-out requests are refused. Names, every code at once, and erasure are the owner's alone.
import { statusOn } from "@jeyos/domain";
import {
  carryOverExpirySchema,
  consentChangeSchema,
  editMemberSchema,
  eraseMemberSchema,
  manilaDate,
  registerMemberSchema,
} from "@jeyos/shared";
import type { ConsentChange, EditMember, RegisterMember } from "@jeyos/shared";
import { z } from "zod";
import express from "express";
import type { Request, Router } from "express";
import { renderSVG } from "uqr";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { carryOverExpiry, expiryOf } from "../membership/ledger.ts";
import { eraseMember } from "./erasure.ts";
import { changeConsents, editMember, replaceCode, replaceEveryCode } from "./member-edits.ts";
import {
  findMember,
  importReconciliation,
  listMembers,
  registerMember,
  searchMembers,
} from "./members.service.ts";
import type { Member } from "./members.service.ts";
import { memberPhotoPath, PHOTO_MAX_BYTES, preparePhoto, saveMemberPhoto } from "./photos.ts";

// The member the :id in the path names. Anything that isn't a member, or was erased, is "not found"
function memberFrom(gym: GymDatabase, localOnly: LocalOnlyDatabase, request: Request): Member {
  const id = Number(request.params.id);
  const member = Number.isSafeInteger(id) ? findMember(gym, localOnly, id) : null;
  if (member === null) {
    throw new HttpError(404, "member_not_found");
  }
  return member;
}

// ?name=ana searches for check-in by name. Without a name, ?date=2026-11-24 is a Manila date for
// the whole list, or nothing for today
const listQuery = z.object({
  name: z.string().optional(),
  date: z.iso.date("Enter a date like 2026-11-24").optional(),
});

// ?date=2026-11-24, go-live day as a Manila date, for the import check
const goLiveQuery = z.object({ date: z.iso.date("Enter a date like 2026-11-24") });

/**
 * POST /, GET / (search by ?name=, or the whole list for ?date=), GET /import-reconciliation?date=,
 * GET /:id, PATCH /:id,
 * GET /:id/qr.svg, POST /:id/photo, GET /:id/photo, POST /:id/consents, POST /:id/code,
 * POST /codes, POST /:id/erasure, and POST /:id/carried-over-expiry. photosDir is config.photosDir.
 */
export function membersRouter(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  photosDir: string,
): Router {
  const router = express.Router();

  router.post(
    "/",
    allow("owner", "staff"),
    validateBody(registerMemberSchema),
    (request, response) => {
      // allow() above has already refused a request with no signed-in account
      const signedIn = signedInAs(request)!;
      const member = registerMember(
        gym,
        localOnly,
        request.body as RegisterMember,
        signedIn,
        new Date(),
      );
      response.status(201).json(member);
    },
  );

  router.get("/", allow("owner", "staff"), (request, response) => {
    const query = listQuery.safeParse(request.query);
    if (!query.success) {
      // The same answer validateBody gives a wrong body
      throw new HttpError(400, "invalid_request", {
        fields: z.flattenError(query.error).fieldErrors,
      });
    }
    const today = manilaDate(new Date());
    // Check-in by name (R16): GET /api/members?name=ana, at most 20. Each member's expiry and
    // status come with them, so the desk sees who must renew before pressing "Check in"
    if (query.data.name !== undefined) {
      const found = searchMembers(gym, localOnly, query.data.name);
      response.json(
        found.map((member) => {
          const expiresOn = expiryOf(gym, member.id);
          return { ...member, expiresOn, status: statusOn(expiresOn, today) };
        }),
      );
      return;
    }
    // The member list with each status (R10, R12). ?date= shows an earlier Manila day as it was
    // then; without it, today
    response.json(listMembers(gym, localOnly, query.data.date ?? today));
  });

  // The go-live import check (U21, R44): the carried-over dates split the way the owner split the
  // paper baseline. Owner only, like entering the dates. Before /:id, which would take the name
  router.get("/import-reconciliation", allow("owner"), (request, response) => {
    const query = goLiveQuery.safeParse(request.query);
    if (!query.success) {
      throw new HttpError(400, "invalid_request", {
        fields: z.flattenError(query.error).fieldErrors,
      });
    }
    response.json(importReconciliation(gym, localOnly, query.data.date, manilaDate(new Date())));
  });

  // expiresOn and status are worked out from the ledger on every read, never stored (KTD8)
  router.get("/:id", allow("owner", "staff"), (request, response) => {
    const member = memberFrom(gym, localOnly, request);
    const expiresOn = expiryOf(gym, member.id);
    response.json({ ...member, expiresOn, status: statusOn(expiresOn, manilaDate(new Date())) });
  });

  // The card's QR code as a picture (R9). Error correction M still reads with a scratched or
  // creased card, and the 32 upper-case characters fit the 25-by-25 size (codes.ts)
  router.get("/:id/qr.svg", allow("owner", "staff"), (request, response) => {
    const { code } = memberFrom(gym, localOnly, request);
    response.type("image/svg+xml").send(renderSVG(code, { ecc: "M" }));
  });

  // Staff fix the phone and email; a new name is the owner's alone (R59). Only the fields sent
  // change, and each change gets its audit row with the old and new values (member-edits.ts)
  router.patch(
    "/:id",
    allow("owner", "staff"),
    validateBody(editMemberSchema),
    (request, response) => {
      const { id } = memberFrom(gym, localOnly, request);
      const result = editMember(
        gym,
        localOnly,
        id,
        request.body as EditMember,
        signedInAs(request)!,
        new Date(),
      );
      if (result === "name_needs_owner") {
        throw new HttpError(403, result);
      }
      response.status(204).end();
    },
  );

  // The picture's own bytes are the body, not a form, so there is no file name to trust or
  // ignore. Any content type is read: the bytes decide what it is (preparePhoto), not the header.
  // Over PHOTO_MAX_BYTES, express.raw stops reading and answers 413 (errors.ts). A member who has a
  // photo gets the new one instead (R59)
  router.post(
    "/:id/photo",
    allow("owner", "staff"),
    express.raw({ type: () => true, limit: PHOTO_MAX_BYTES }),
    async (request, response) => {
      const id = Number(request.params.id);
      // A JSON body was already read by express.json(), so it arrives here as an object
      const jpeg = Buffer.isBuffer(request.body) ? await preparePhoto(request.body) : null;
      if (jpeg === null) {
        throw new HttpError(415, "not_a_photo");
      }
      const result = Number.isSafeInteger(id)
        ? saveMemberPhoto(gym, localOnly, photosDir, id, jpeg, signedInAs(request)!, new Date())
        : "member_not_found";
      if (result !== "saved") {
        throw new HttpError(404, result);
      }
      response.status(204).end();
    },
  );

  // A change of mind about the online backup or reminders (R8). A new backup answer moves the
  // member's details and photo to the other file and folder (KTD13)
  router.post(
    "/:id/consents",
    allow("owner", "staff"),
    validateBody(consentChangeSchema),
    (request, response) => {
      const { id } = memberFrom(gym, localOnly, request);
      changeConsents(
        gym,
        localOnly,
        photosDir,
        id,
        request.body as ConsentChange,
        signedInAs(request)!,
        new Date(),
      );
      response.status(204).end();
    },
  );

  // A lost or shared card (R9): the old code stops working at the door, and the card screen draws
  // the new one from qr.svg
  router.post("/:id/code", allow("owner", "staff"), (request, response) => {
    const { id } = memberFrom(gym, localOnly, request);
    replaceCode(gym, id, signedInAs(request)!, new Date());
    response.status(204).end();
  });

  // Every member's code at once, if the online copy is ever exposed (R9, KTD13). Owner only:
  // every member then needs a new card
  router.post("/codes", allow("owner"), (request, response) => {
    response.json({ replaced: replaceEveryCode(gym, signedInAs(request)!, new Date()) });
  });

  // Erasing a former member on request (R62). Owner only, with a reason for the audit log
  router.post(
    "/:id/erasure",
    allow("owner"),
    validateBody(eraseMemberSchema),
    (request, response) => {
      const id = Number(request.params.id);
      const { reason } = request.body as z.infer<typeof eraseMemberSchema>;
      const result = Number.isSafeInteger(id)
        ? eraseMember(gym, localOnly, photosDir, id, reason, signedInAs(request)!, new Date())
        : "member_not_found";
      if (result !== "erased") {
        throw new HttpError(404, result);
      }
      response.status(204).end();
    },
  );

  // Behind the same guard as every member route, so nobody on the gym Wi-Fi can fetch a face by
  // guessing a URL (KTD6). The door gets photos through its scan answer instead (U5)
  router.get("/:id/photo", allow("owner", "staff"), (request, response, next) => {
    const id = Number(request.params.id);
    const path = Number.isSafeInteger(id) ? memberPhotoPath(gym, localOnly, photosDir, id) : null;
    if (path === null) {
      throw new HttpError(404, "photo_not_found");
    }
    response.type("image/jpeg").sendFile(path, (error) => {
      // The row says there is a photo but the file is gone: a power cut between saving the row
      // and the file (photos.ts). The screen shows no photo, the same as for a member without one
      if (error !== undefined) {
        next(response.headersSent ? error : new HttpError(404, "photo_not_found"));
      }
    });
  });

  // The owner copies an existing member's expiry from the logbook or wall list (R44). Owner only:
  // staff can't make someone active without a payment (R4)
  router.post(
    "/:id/carried-over-expiry",
    allow("owner"),
    validateBody(carryOverExpirySchema),
    (request, response) => {
      const { expiresOn } = request.body as z.infer<typeof carryOverExpirySchema>;
      const id = Number(request.params.id);
      const result = Number.isSafeInteger(id)
        ? carryOverExpiry(gym, id, expiresOn, signedInAs(request)!, new Date())
        : "member_not_found";
      if (result !== "saved") {
        throw new HttpError(result === "already_carried_over" ? 409 : 404, result);
      }
      response.status(204).end();
    },
  );

  return router;
}
