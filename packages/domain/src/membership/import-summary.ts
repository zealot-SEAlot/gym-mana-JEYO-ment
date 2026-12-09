// The go-live import check (U21, R44): the owner counts the logbook and wall list on paper before
// install, split into members still active and members already expired on go-live day. After the
// carried-over dates are typed in, the same split of what was entered must match the paper.

import { isActiveOn } from "./expiry.ts";

export interface ImportSummary {
  stillActive: number;
  alreadyExpired: number;
}

/**
 * Splits carried-over expiry dates the way the paper baseline is split: still active on go-live
 * day, counting the expiry day itself (R55), or already expired.
 */
export function importSummary(expiries: readonly string[], goLiveDay: string): ImportSummary {
  const stillActive = expiries.filter((expiresOn) => isActiveOn(expiresOn, goLiveDay)).length;
  return { stillActive, alreadyExpired: expiries.length - stillActive };
}
