// The renewal route (R11, R27, U7), mounted at /api/renewals. Owner and staff take renewals at the
// desk. Voids are the owner's, through U12's corrections screen, and back-entries come through
// U13's outage screen: both call ledger.ts with their own context (KTD19).
import { renewalSchema } from "@jeyos/shared";
import type { RenewalForm } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase } from "../db/client.ts";
import { validateBody } from "../http/validate.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { renewMember } from "./ledger.ts";

/** POST /: renews a member now and answers the renewal id and the new expiry date. */
export function renewalsRouter(gym: GymDatabase): Router {
  const router = express.Router();

  router.post("/", allow("owner", "staff"), validateBody(renewalSchema), (request, response) => {
    // The server's clock, never a time the screen sends (KTD19)
    const context = normalEntry(signedInAs(request)!, new Date());
    response.status(201).json(renewMember(gym, context, request.body as RenewalForm));
  });

  return router;
}
