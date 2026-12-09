import { addDays, DEFAULT_INSIGHT_SETTINGS } from "@jeyos/shared";
import { describe, expect, it } from "vitest";

import { renewalRisk } from "./renewal-risk.ts";

const TODAY = "2026-11-30";
const RULES = DEFAULT_INSIGHT_SETTINGS;
// The recent 14 days run from November 17 to today; the usual 8 weeks from September 22 to November 16
const RECENT_FROM = "2026-11-17";
const USUAL_FROM = "2026-09-22";

/** Three visits a week, Monday, Wednesday, and Friday style, for the 8 usual weeks: 24 visits. */
function threeAWeek(from = USUAL_FROM, weeks = 8): string[] {
  return Array.from({ length: weeks }, (_, week) =>
    [0, 2, 4].map((day) => addDays(from, week * 7 + day)),
  ).flat();
}

/** `count` visits in the recent days, a day apart from November 17. */
function recent(count: number): string[] {
  return Array.from({ length: count }, (_, day) => addDays(RECENT_FROM, day * 2));
}

const EXPIRES_IN_20_DAYS = "2026-12-20";

function risk(visitDays: string[], expiresOn: string | null = EXPIRES_IN_20_DAYS) {
  return renewalRisk(
    { expiresOn, firstVisitOn: visitDays.sort()[0] ?? null, visitDays },
    TODAY,
    RULES,
  );
}

describe("renewalRisk (R30, KTD12)", () => {
  it("flags a member who came 3 times a week for 8 weeks, once in the last 14 days, and expires in 20 days", () => {
    expect(risk([...threeAWeek(), ...recent(1)])).toEqual({
      verdict: "at_risk",
      expiresOn: EXPIRES_IN_20_DAYS,
      daysLeft: 20,
      recentVisits: 1,
      recentDays: 14,
      usualVisits: 24,
      usualDays: 56,
    });
  });

  it("flags 2 visits in the last 14 days, because 1 visit a week is below half of 3", () => {
    expect(risk([...threeAWeek(), ...recent(2)])).toMatchObject({
      verdict: "at_risk",
      recentVisits: 2,
    });
  });

  it("doesn't flag exactly half: 3 visits in 14 days is 1.5 a week, not below half of 3", () => {
    expect(risk([...threeAWeek(), ...recent(3)])).toMatchObject({
      verdict: "steady",
      recentVisits: 3,
    });
  });

  it("doesn't flag a member with steady visits", () => {
    expect(risk([...threeAWeek(USUAL_FROM, 10)])).toMatchObject({
      verdict: "steady",
      recentVisits: 6,
      usualVisits: 24,
    });
  });

  it("counts a day once, however many times the member came in", () => {
    const visits = [...threeAWeek(), ...recent(1)];
    expect(risk([...visits, ...visits])).toMatchObject({ recentVisits: 1, usualVisits: 24 });
  });

  it("compares a newer member only with the weeks since their first visit", () => {
    // First visit 4 weeks ago today: 2 usual weeks (6 visits, 3 a week), then 1 recent visit
    const visits = [...threeAWeek("2026-11-03", 2), ...recent(1)];
    expect(risk(visits)).toMatchObject({
      verdict: "at_risk",
      usualVisits: 6,
      usualDays: 14,
    });
  });

  it("says more data is needed until the member has 4 weeks of visits (R32)", () => {
    // First visit 26 days ago: 27 days of visits with today, a day short of 4 weeks
    expect(risk([addDays(TODAY, -26), ...recent(1)])).toEqual({
      verdict: "more_data",
      expiresOn: EXPIRES_IN_20_DAYS,
      daysLeft: 20,
      firstVisitOn: "2026-11-04",
    });
    // A day earlier makes 4 weeks, so the rule runs
    expect(risk([addDays(TODAY, -27), ...recent(4)])).toMatchObject({ verdict: "steady" });
  });

  it("says more data is needed for a member who never visited", () => {
    expect(risk([])).toMatchObject({ verdict: "more_data", firstVisitOn: null });
  });

  it("checks a member only when their membership ends within 30 days", () => {
    const dropped = [...threeAWeek(), ...recent(1)];
    expect(risk(dropped, addDays(TODAY, 30))).toMatchObject({ verdict: "at_risk", daysLeft: 30 });
    expect(risk(dropped, addDays(TODAY, 31))).toBeNull();
    // The expiry day itself is still active
    expect(risk(dropped, TODAY)).toMatchObject({ verdict: "at_risk", daysLeft: 0 });
  });

  it("leaves out members who already expired or were never active", () => {
    expect(risk(threeAWeek(), addDays(TODAY, -1))).toBeNull();
    expect(risk(threeAWeek(), null)).toBeNull();
  });

  it("doesn't count a member who stopped before the usual weeks as a drop", () => {
    // No visits in the usual weeks or the recent days: there is nothing to drop from
    expect(risk(["2026-08-01"])).toMatchObject({
      verdict: "steady",
      recentVisits: 0,
      usualVisits: 0,
    });
  });

  it("uses the owner's own numbers", () => {
    const visits = [...threeAWeek(), ...recent(3)];
    const stricter = { ...RULES, dropPercent: 60 };
    expect(
      renewalRisk(
        { expiresOn: EXPIRES_IN_20_DAYS, firstVisitOn: USUAL_FROM, visitDays: visits },
        TODAY,
        stricter,
      ),
    ).toMatchObject({ verdict: "at_risk" });
  });
});
