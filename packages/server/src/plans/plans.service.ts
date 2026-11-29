// The owner's membership plans and the walk-in day-pass price (R6, R7, R60, KTD18). Built in U7.
// A renewal copies its plan's length and price when it is paid (membership/ledger.ts), so editing
// a plan here changes only later renewals.
import { plans } from "@jeyos/domain";
import type { EditPlanForm, PlanForm } from "@jeyos/shared";
import { pesosToCentavos } from "@jeyos/shared";
import Database from "better-sqlite3";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";

import type { GymDatabase } from "../db/client.ts";
import { registerSetting } from "../settings/settings.ts";

// The walk-in day-pass price, set by the owner beside the plans (R6). ₱80 until the owner sets it.
// U9 reads it with readSetting when it sells a pass, and the pass copies it (R7)
export const dayPassPrice = registerSetting(
  "plans.dayPassPriceCentavos",
  z.number().int().positive(),
  8000,
);

export type Plan = typeof plans.$inferSelect;

/** Every plan, retired ones last, each group by name. The Renew screen offers only active ones. */
export function listPlans(gym: GymDatabase): Plan[] {
  return gym.select().from(plans).orderBy(asc(plans.retired), asc(plans.name)).all();
}

// plans_active_name: two active plans can't share a name, ignoring case (schema session, block 3)
function nameTaken(error: unknown): boolean {
  return error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

function columnsOf(form: PlanForm) {
  return {
    name: form.name,
    // Text to centavos without multiplying a decimal (KTD7)
    priceCentavos: pesosToCentavos(form.price),
    length: form.length,
    lengthUnit: form.lengthUnit,
  };
}

/** Adds an active plan and returns it, or "name_taken" when an active plan has that name. */
export function addPlan(gym: GymDatabase, form: PlanForm): Plan | "name_taken" {
  try {
    return gym.insert(plans).values(columnsOf(form)).returning().get();
  } catch (error) {
    if (nameTaken(error)) {
      return "name_taken";
    }
    throw error;
  }
}

/**
 * Changes a plan's name, price, or length, or retires it (R60). Past renewals keep the copies they
 * made, so members already on it keep their dates (R7). Bringing a retired plan back fails with
 * "name_taken" if an active plan now has its name.
 */
export function editPlan(
  gym: GymDatabase,
  id: number,
  form: EditPlanForm,
): Plan | "name_taken" | "plan_not_found" {
  try {
    const plan = gym
      .update(plans)
      .set({ ...columnsOf(form), retired: form.retired })
      .where(eq(plans.id, id))
      .returning()
      .get();
    return plan ?? "plan_not_found";
  } catch (error) {
    if (nameTaken(error)) {
      return "name_taken";
    }
    throw error;
  }
}
