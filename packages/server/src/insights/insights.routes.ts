// The owner's insights routes (R29 to R33, KTD12, U15), mounted at /api/insights. All of them are
// the owner's alone: they show which members may not renew and what the shelf sells (R4). In demo
// mode these routes, and only these, read the demo database (KTD12): scans, sales, and every
// other route keep reading and writing the real one.
import { insightSettingsSchema, manilaDate } from "@jeyos/shared";
import type { InsightSettings } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { validateBody } from "../http/validate.ts";
import { readSetting, writeSetting } from "../settings/settings.ts";
import type { InsightSource } from "./insights.service.ts";
import { insightRules, ownerInsights } from "./insights.service.ts";

/**
 * GET /: both insights for today. GET /demo-mode: whether demo mode is on, for the banner.
 * PATCH /rules: the owner's numbers. demo is the demo database, or null when demo mode is off.
 */
export function insightsRouter(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  demo: InsightSource | null,
): Router {
  const router = express.Router();

  // The owner's numbers always come from the real database, so tuning them while presenting
  // carries over once demo mode is off
  router.get("/", allow("owner"), (_request, response) => {
    const source = demo ?? { gym, localOnly };
    response.json({
      demo: demo !== null,
      ...ownerInsights(source, readSetting(gym, insightRules), manilaDate(new Date())),
    });
  });

  router.get("/demo-mode", allow("owner"), (_request, response) => {
    response.json({ demo: demo !== null });
  });

  router.patch(
    "/rules",
    allow("owner"),
    validateBody(insightSettingsSchema),
    (request, response) => {
      const rules = request.body as InsightSettings;
      writeSetting(gym, insightRules, rules, signedInAs(request)!.accountId);
      response.json(rules);
    },
  );

  return router;
}
