// This release's name and its intended-changes list (KTD17, U20 step 3). The release lead edits
// this one file in each release's pull request: a new version, and the list emptied, then filled
// with any change to an expiry date or a report total the release makes on purpose.
import type { IntendedChange } from "./snapshot.ts";

export const THIS_RELEASE: { version: string; intendedChanges: readonly IntendedChange[] } = {
  // Shown on the System Status screen, and written into each pre-update copy
  version: "0.1.0",
  // Each entry names one snapshot value with its value before and after, and why, for example
  // { key: "expiry.12", before: "2026-12-01", after: "2026-12-03", why: "Fixes the month-end rule" }.
  // A difference missing from this list stops the upgrade and restores the copy
  intendedChanges: [],
};
