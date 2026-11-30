// The owner's insights on the gym PC (R29 to R33, KTD12, U15). The domain runs the two rules
// (packages/domain/src/insights); this adds the owner's numbers from settings and each member's
// name, which may live in the local-only file the domain never reads (KTD13).
import { renewalRisks, stockRunouts } from "@jeyos/domain";
import { DEFAULT_INSIGHT_SETTINGS, insightSettingsSchema } from "@jeyos/shared";
import type { InsightSettings } from "@jeyos/shared";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { listMembers } from "../members/members.service.ts";
import { registerSetting } from "../settings/settings.ts";

/** Where the insights read their records: the gym's two files, or the demo's (demo-data.ts). */
export interface InsightSource {
  gym: GymDatabase;
  localOnly: LocalOnlyDatabase;
}

// The KTD12 numbers until the owner changes them, as one setting so the form saves them together
// and the history check across two of them (insightSettingsSchema) always sees both (KTD18)
export const insightRules = registerSetting(
  "insights.rules",
  insightSettingsSchema,
  DEFAULT_INSIGHT_SETTINGS,
);

/**
 * Both insights for a Manila day, read from source: the gym's files, or the demo's in demo mode.
 * An erased member (R62) is never listed, since ledgersOf leaves erased members out.
 */
export function ownerInsights(source: InsightSource, rules: InsightSettings, today: string) {
  const names = new Map(
    listMembers(source.gym, source.localOnly, today).map((member) => [member.id, member.name]),
  );
  return {
    today,
    rules,
    members: renewalRisks(source.gym, today, rules).map((row) => ({
      ...row,
      name: names.get(row.memberId) ?? "",
    })),
    products: stockRunouts(source.gym, today, rules),
  };
}
