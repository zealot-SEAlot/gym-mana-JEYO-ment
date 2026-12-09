import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { readSetting } from "../settings/settings.ts";
import { addPlan, dayPassPrice, editPlan, listPlans } from "./plans.service.ts";
import type { Plan } from "./plans.service.ts";

const MONTHLY = { name: "Monthly", price: "800", length: 1, lengthUnit: "month" } as const;

describe("plans", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;

  beforeEach(() => {
    ({ sqlite, db: gym } = openTestDatabase());
  });

  afterEach(() => {
    sqlite.close();
  });

  const added = (form: Parameters<typeof addPlan>[1] = MONTHLY) => addPlan(gym, form) as Plan;

  it("stores a ₱800.50 plan as 80050 centavos with its length, active", () => {
    expect(addPlan(gym, { ...MONTHLY, price: "800.50" })).toEqual({
      id: 1,
      name: "Monthly",
      priceCentavos: 80050,
      length: 1,
      lengthUnit: "month",
      retired: false,
    });
  });

  it("refuses a second active plan with the same name, ignoring case", () => {
    added();

    expect(addPlan(gym, { ...MONTHLY, name: "MONTHLY" })).toBe("name_taken");
  });

  it("lists active plans by name, then retired ones", () => {
    const old = added({ ...MONTHLY, name: "Old Monthly" });
    editPlan(gym, old.id, { ...MONTHLY, name: "Old Monthly", retired: true });
    added({ ...MONTHLY, name: "Student Monthly", price: "600" });
    added({ ...MONTHLY, name: "3-Month", length: 3 });

    expect(listPlans(gym).map((plan) => [plan.name, plan.retired])).toEqual([
      ["3-Month", false],
      ["Student Monthly", false],
      ["Old Monthly", true],
    ]);
  });

  it("changes a plan's price and length", () => {
    const plan = added();

    expect(
      editPlan(gym, plan.id, {
        ...MONTHLY,
        price: "900",
        length: 30,
        lengthUnit: "day",
        retired: false,
      }),
    ).toMatchObject({ priceCentavos: 90000, length: 30, lengthUnit: "day" });
  });

  it("lets a new plan take a retired plan's name, and refuses bringing the old one back", () => {
    const old = added();
    editPlan(gym, old.id, { ...MONTHLY, retired: true });

    const replacement = added();
    expect(replacement.retired).toBe(false);
    expect(editPlan(gym, old.id, { ...MONTHLY, retired: false })).toBe("name_taken");
    // Renaming either one to the other's name while both are active is refused too
    const student = added({ ...MONTHLY, name: "Student" });
    expect(editPlan(gym, student.id, { ...MONTHLY, retired: false })).toBe("name_taken");
  });

  it("answers not found for a plan that doesn't exist", () => {
    expect(editPlan(gym, 99, { ...MONTHLY, retired: false })).toBe("plan_not_found");
  });

  it("gives ₱80 as the day-pass price until the owner sets one", () => {
    expect(readSetting(gym, dayPassPrice)).toBe(8000);
  });
});
