// The plan routes (R6, R60, U7), mounted at /api/plans. Staff read plans to renew members; only
// the owner adds, edits, or retires them and sets the day-pass price (R4).
import { dayPassPriceSchema, editPlanSchema, pesosToCentavos, planSchema } from "@jeyos/shared";
import type { EditPlanForm, PlanForm } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";
import type { z } from "zod";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { readSetting, writeSetting } from "../settings/settings.ts";
import { addPlan, dayPassPrice, editPlan, listPlans } from "./plans.service.ts";

/** GET /, POST /, PATCH /:id, GET /day-pass-price, and PATCH /day-pass-price. */
export function plansRouter(gym: GymDatabase): Router {
  const router = express.Router();

  router.get("/", allow("owner", "staff"), (_request, response) => {
    response.json(listPlans(gym));
  });

  router.post("/", allow("owner"), validateBody(planSchema), (request, response) => {
    const plan = addPlan(gym, request.body as PlanForm);
    if (plan === "name_taken") {
      throw new HttpError(409, plan);
    }
    response.status(201).json(plan);
  });

  // Before /:id, so "day-pass-price" is never read as a plan id
  router.get("/day-pass-price", allow("owner", "staff"), (_request, response) => {
    response.json({ priceCentavos: readSetting(gym, dayPassPrice) });
  });

  router.patch(
    "/day-pass-price",
    allow("owner"),
    validateBody(dayPassPriceSchema),
    (request, response) => {
      const { price } = request.body as z.infer<typeof dayPassPriceSchema>;
      const priceCentavos = pesosToCentavos(price);
      writeSetting(gym, dayPassPrice, priceCentavos, signedInAs(request)!.accountId);
      response.json({ priceCentavos });
    },
  );

  router.patch("/:id", allow("owner"), validateBody(editPlanSchema), (request, response) => {
    const id = Number(request.params.id);
    const plan = Number.isSafeInteger(id)
      ? editPlan(gym, id, request.body as EditPlanForm)
      : "plan_not_found";
    if (typeof plan === "string") {
      throw new HttpError(plan === "name_taken" ? 409 : 404, plan);
    }
    response.json(plan);
  });

  return router;
}
