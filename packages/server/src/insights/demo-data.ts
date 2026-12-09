// Sample history for presenting the owner's insights (R33, KTD12, U15). It is a separate gym
// database built in memory each time the server starts in demo mode, so its history always ends
// yesterday, it never mixes with the gym's real records, and there is no file to delete when
// demo mode is turned off at handover. Only the insights routes read it: door scans, sales, and
// every other screen keep using the real database (KTD12).
// The records go in through the same services the desk uses, so the sample can't hold anything
// the real system would refuse. Every name here is made up.
import { accounts } from "@jeyos/domain";
import { addDays, CONSENT_TEXT, manilaDate, registerMemberSchema } from "@jeyos/shared";

import { checkInAtDesk } from "../checkins/checkin.service.ts";
import { openGymDatabase, openLocalOnlyDatabase } from "../db/client.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale } from "../sales/sales.service.ts";
import { recordRestock } from "../stock/restock.service.ts";
import type { InsightSource } from "./insights.service.ts";

// The demo's own owner account, which every sample record names. Nobody can sign in with it:
// sign-in reads the real database
const DEMO_OWNER = { accountId: 1, role: "owner", displayName: "Demo" } as const;

// Which days of the week a member who comes n times a week comes, spread out
const WEEKDAYS = [1, 3, 5, 0, 2, 4, 6];
// The recent days, 13 to 1 days ago, in the order a dropping member's last visits fill them
const RECENT_DAYS = [12, 8, 4, 10, 6, 2, 13, 11, 9, 7, 5, 3, 1];

// Each sample member: when they joined, how often they came before the last 14 days, how many
// times in those 14 days, and when their membership ends. The comment says what insights show
interface SampleMember {
  name: string;
  joinedDaysAgo: number;
  usualPerWeek: number;
  recentVisits: number;
  expiresInDays: number;
}

const MEMBERS: SampleMember[] = [
  // Flagged: 3 a week, then once in 14 days, and ends in 9 days
  { name: "Ben Dizon", joinedDaysAgo: 70, usualPerWeek: 3, recentVisits: 1, expiresInDays: 9 },
  // Flagged: 4 a week, then twice in 14 days
  { name: "Carla Reyes", joinedDaysAgo: 70, usualPerWeek: 4, recentVisits: 2, expiresInDays: 20 },
  // Flagged: 3 a week, then not at all, and ends in 4 days
  { name: "Fred Lim", joinedDaysAgo: 63, usualPerWeek: 3, recentVisits: 0, expiresInDays: 4 },
  // Steady
  { name: "Ana Santos", joinedDaysAgo: 70, usualPerWeek: 3, recentVisits: 6, expiresInDays: 12 },
  { name: "Dan Cruz", joinedDaysAgo: 56, usualPerWeek: 2, recentVisits: 4, expiresInDays: 25 },
  // More data needed: joined 2 weeks ago
  { name: "Ella Mendoza", joinedDaysAgo: 15, usualPerWeek: 3, recentVisits: 5, expiresInDays: 16 },
  // Not checked: their memberships end after 30 days, even though Hugo's visits dropped
  { name: "Gina Torres", joinedDaysAgo: 70, usualPerWeek: 3, recentVisits: 6, expiresInDays: 60 },
  { name: "Hugo Bautista", joinedDaysAgo: 70, usualPerWeek: 3, recentVisits: 1, expiresInDays: 75 },
];

// Each sample shelf item: when it was first stocked and with how many, and how many sold on each
// day before today, counting back from yesterday (1 day ago)
interface SampleProduct {
  name: string;
  price: string;
  stockedDaysAgo: number;
  stocked: number;
  soldDaysAgo: (daysAgo: number) => number;
}

const PRODUCTS: SampleProduct[] = [
  // Restock: 2 a day, 10 left, so about 5 days
  { name: "Energy drink", price: "45", stockedDaysAgo: 40, stocked: 88, soldDaysAgo: () => 2 },
  // Enough: 3 a day, 63 left, so about 21 days
  { name: "Bottled water", price: "20", stockedDaysAgo: 30, stocked: 150, soldDaysAgo: () => 3 },
  // Not selling: a few early on, none in the last 14 days
  {
    name: "Protein bar",
    price: "85",
    stockedDaysAgo: 45,
    stocked: 20,
    soldDaysAgo: (daysAgo) => (daysAgo > 20 && daysAgo % 5 === 0 ? 1 : 0),
  },
  // More data needed: first stocked 6 days ago
  {
    name: "Pre-workout sachet",
    price: "60",
    stockedDaysAgo: 6,
    stocked: 30,
    soldDaysAgo: () => 1,
  },
];

/** A fresh demo database in memory, with sample history up to the day before now. */
export function demoDatabase(now: Date): InsightSource {
  const gym = openGymDatabase(":memory:");
  const localOnly = openLocalOnlyDatabase(":memory:");
  gym
    .insert(accounts)
    .values({
      id: DEMO_OWNER.accountId,
      displayName: DEMO_OWNER.displayName,
      signInName: "demo",
      role: "owner",
      passwordHash: "no sign-in",
      passwordHashMethod: "argon2id",
    })
    .run();

  // Every record must be typed in after the one before (the clock guard, KTD7), so each step is
  // collected with its moment and then run in time order
  const today = manilaDate(now);
  const at = (daysAgo: number, hour: number) =>
    new Date(`${addDays(today, -daysAgo)}T${String(hour).padStart(2, "0")}:00:00+08:00`);
  const steps: { moment: Date; run: () => void }[] = [];

  MEMBERS.forEach((sample, index) => {
    let id = 0;
    const joined = at(sample.joinedDaysAgo, 6);
    steps.push({
      moment: joined,
      run: () => {
        ({ id } = registerMember(
          gym,
          localOnly,
          registerMemberSchema.parse({
            name: sample.name,
            phone: `0917000${String(index).padStart(4, "0")}`,
            email: "",
            consentTextVersion: CONSENT_TEXT.version,
            storeOnGymPc: true,
            onlineBackup: true,
            reminders: false,
          }),
          DEMO_OWNER,
          joined,
        ));
        carryOverExpiry(gym, id, addDays(today, sample.expiresInDays), DEMO_OWNER, joined);
      },
    });
    const weekdays = WEEKDAYS.slice(0, sample.usualPerWeek);
    const recent = RECENT_DAYS.slice(0, sample.recentVisits);
    for (let daysAgo = sample.joinedDaysAgo - 1; daysAgo >= 1; daysAgo -= 1) {
      if (daysAgo >= 14 ? weekdays.includes(daysAgo % 7) : recent.includes(daysAgo)) {
        // Spread over the morning, one member an hour, so no two visits share a moment
        const moment = at(daysAgo, 7 + index);
        steps.push({
          moment,
          run: () => {
            if (checkInAtDesk(gym, id, normalEntry(DEMO_OWNER, moment)) !== "checked_in") {
              throw new Error(`Demo check-in refused for ${sample.name}`);
            }
          },
        });
      }
    }
  });

  PRODUCTS.forEach((sample, index) => {
    let productId = 0;
    const stocked = at(sample.stockedDaysAgo, 5);
    steps.push({
      moment: stocked,
      run: () => {
        ({ id: productId } = addProduct(gym, {
          name: sample.name,
          kind: "sealed",
          price: sample.price,
          lowStockLevel: 5,
          takesAddOns: false,
          needsMember: false,
        }));
        recordRestock(gym, normalEntry(DEMO_OWNER, stocked), {
          productId,
          quantity: sample.stocked,
          amountPaid: null,
        });
      },
    });
    for (let daysAgo = sample.stockedDaysAgo - 1; daysAgo >= 1; daysAgo -= 1) {
      const quantity = sample.soldDaysAgo(daysAgo);
      if (quantity > 0) {
        // In the afternoon, after the morning's visits
        const moment = at(daysAgo, 15 + index);
        steps.push({
          moment,
          run: () => {
            recordSale(gym, normalEntry(DEMO_OWNER, moment), {
              method: "cash",
              referenceNumber: null,
              lines: [{ productId, quantity, addOnIds: [], memberId: null }],
            });
          },
        });
      }
    }
  });

  // Array sort keeps equal moments in the order they were pushed, so a member is registered
  // before their first visit and a product stocked before its first sale
  for (const step of steps.sort((a, b) => a.moment.getTime() - b.moment.getTime())) {
    step.run();
  }
  return { gym, localOnly };
}
