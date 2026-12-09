// Registering members and reading them back (R8, R9, R53). Built in U4; U8's edits are in
// member-edits.ts and photos.ts, and its erasure in erasure.ts.
// A member is three rows: members (the code, no personal data), consents (the three answers),
// and member_details (name, phone, email, photo). The online-backup answer decides which file
// holds member_details: the gym database, or the local-only file Litestream never copies (KTD13).
import {
  consents,
  expiryDate,
  importSummary,
  ledgersOf,
  localAuditPersonalValues,
  memberDetails,
  members,
  statusOn,
} from "@jeyos/domain";
import type { RegisterMember } from "@jeyos/shared";
import { manilaDate } from "@jeyos/shared";
import { and, asc, desc, eq } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { enteredNow } from "../db/record-columns.ts";
import { newMemberCode } from "./codes.ts";

export interface Member {
  id: number;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  hasPhoto: boolean;
  // The newest consent answers (R8), so the member page shows what can be changed
  onlineBackup: boolean;
  reminders: boolean;
}

/** What findDetails found for a member who exists. */
export type FoundDetails = NonNullable<ReturnType<typeof findDetails>>;

/**
 * Saves a change to a member's details with its member_edit audit row, in one transaction (KTD9).
 * The changed personal values, like ("phone", old, new), go in audit_personal_values so an erasure
 * can blank them (R62), in the same file as the details: the gym database for a member who agreed
 * to the online backup, and the local-only file for one who declined it, so their values never
 * reach the replicated gym file (KTD13). The audit_log row, with who and when and no values, is
 * always in the gym database.
 *
 * change makes the edit in found.file. In the local-only file, the values and the change are one
 * transaction of that file, run last inside the gym transaction, so a failure there saves nothing.
 * ponytail: a gym commit that fails after the local-only commit (disk full, power cut mid-save)
 * leaves the change saved and its values pointing at an audit row that was never saved
 *
 * Filed under the day of the edit: a member edit changes no report figure, so it never marks an
 * earlier day's report as changed after closing (U11).
 */
export function saveMemberEdit(
  gym: GymDatabase,
  found: FoundDetails,
  memberId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  now: Date,
  values: { field: string; before: string | null; after: string | null }[],
  change: () => void,
): void {
  const personalValues = values.map((value) => ({ memberId, ...value }));
  gym.transaction(() => {
    const auditLogId = writeAudit(gym, {
      tableName: "member_details",
      rowId: memberId,
      action: "member_edit",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: manilaDate(now),
      personalValues: found.onlineBackup ? personalValues : undefined,
    });
    if (found.onlineBackup) {
      change();
      return;
    }
    found.file.transaction(() => {
      for (const value of personalValues) {
        found.file
          .insert(localAuditPersonalValues)
          .values({ auditLogId, ...value })
          .run();
      }
      change();
    });
  });
}

/**
 * Saves a new member and returns their id and QR code. Photos come separately (U4b), so a
 * member who declines one simply never gets one (R8).
 *
 * Two files, one outcome: the gym rows go in first, inside the gym transaction, and the details
 * go in last. If the details can't be saved, the error rolls the gym rows back, so no member is
 * left without a name. If the clock guard (KTD7) refuses the member row, nothing reaches either file.
 */
export function registerMember(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  form: RegisterMember,
  by: Pick<SignedIn, "accountId" | "displayName">,
  now: Date,
): { id: number; code: string } {
  const entered = enteredNow(by, now);
  return gym.transaction((tx) => {
    const { id, code } = tx
      .insert(members)
      .values({ ...entered, code: newMemberCode() })
      .returning({ id: members.id, code: members.code })
      .get();
    tx.insert(consents)
      .values({
        ...entered,
        memberId: id,
        consentTextVersion: form.consentTextVersion,
        storeOnGymPc: form.storeOnGymPc,
        onlineBackup: form.onlineBackup,
        reminders: form.reminders,
      })
      .run();
    const details = { memberId: id, name: form.name, phone: form.phone, email: form.email };
    if (form.onlineBackup) {
      tx.insert(memberDetails).values(details).run();
    } else {
      // ponytail: the one gap is a gym commit that fails after this line (disk full, power cut
      // mid-save). This row then stays behind, and the next member gets the same id, so this
      // overwrites it instead of refusing that member
      localOnly
        .insert(memberDetails)
        .values(details)
        .onConflictDoUpdate({ target: memberDetails.memberId, set: details })
        .run();
    }
    // The column allows empty only after an erasure, so a new member always has a code
    return { id, code: code! };
  });
}

/**
 * Where a member's details live and what they say, or null for an id that doesn't exist or was
 * erased (R62). onlineBackup says which file: photos.ts uses it to pick the photo folder too.
 */
export function findDetails(gym: GymDatabase, localOnly: LocalOnlyDatabase, id: number) {
  const member = gym
    .select({
      code: members.code,
      onlineBackup: consents.onlineBackup,
      reminders: consents.reminders,
    })
    .from(members)
    .innerJoin(consents, eq(consents.memberId, members.id))
    .where(and(eq(members.id, id), eq(members.erased, false)))
    // A change of mind adds a consent row, and the newest one counts (R8)
    .orderBy(desc(consents.id))
    .limit(1)
    .get();
  if (member === undefined) {
    return null;
  }
  // Read from the file the newest answer points at, never "whichever has a row": a row left
  // behind in the other file must not show
  const file = member.onlineBackup ? gym : localOnly;
  const details = file.select().from(memberDetails).where(eq(memberDetails.memberId, id)).get();
  if (details === undefined) {
    return null;
  }
  return {
    file,
    onlineBackup: member.onlineBackup,
    reminders: member.reminders,
    code: member.code!,
    details,
  };
}

/**
 * Members whose name contains the typed text, ignoring case, for check-in by name (R16), sorted
 * by name, at most 20. Names live in two files, so both are read; findMember then keeps only the
 * row each member's newest backup answer points at, and leaves out erased members.
 * ponytail: reads every name, which takes a moment at the hundreds of members the gym has (plan,
 * Dependencies); a search index waits until the member list is in the thousands
 */
export function searchMembers(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  text: string,
): Member[] {
  const wanted = text.trim().toLocaleLowerCase();
  if (wanted === "") {
    return [];
  }
  const ids = new Set(
    [gym, localOnly]
      .flatMap((file) =>
        file
          .select({ memberId: memberDetails.memberId, name: memberDetails.name })
          .from(memberDetails)
          .all(),
      )
      .filter((row) => row.name.toLocaleLowerCase().includes(wanted))
      .map((row) => row.memberId),
  );
  return [...ids]
    .map((id) => findMember(gym, localOnly, id))
    .filter(
      (member): member is Member =>
        member !== null && member.name.toLocaleLowerCase().includes(wanted),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 20);
}

/**
 * Every member who isn't erased, with their name, expiry, and status on a Manila day (R10, R12),
 * by name. Each name comes from the file the member's newest backup answer points at (KTD13).
 * asOf limits it to what had happened by that day (domain ledgersOf), so an earlier day's
 * expiring-soon list shows what that day showed.
 */
export function listMembers(gym: GymDatabase, localOnly: LocalOnlyDatabase, manilaDay: string) {
  const ledgers = ledgersOf(gym, { asOf: manilaDay });
  // Oldest answer first, so the newest one is the last set (R8)
  const backup = new Map<number, boolean>();
  for (const { memberId, onlineBackup } of gym
    .select({ memberId: consents.memberId, onlineBackup: consents.onlineBackup })
    .from(consents)
    .orderBy(asc(consents.id))
    .all()) {
    backup.set(memberId, onlineBackup);
  }
  const namesIn = (file: GymDatabase) =>
    new Map(
      file
        .select({ memberId: memberDetails.memberId, name: memberDetails.name })
        .from(memberDetails)
        .all()
        .map(({ memberId, name }) => [memberId, name]),
    );
  const names = { gym: namesIn(gym), localOnly: namesIn(localOnly) };
  return [...ledgers]
    .map(([id, ledger]) => {
      const expiresOn = expiryDate(ledger);
      const name = (backup.get(id) === true ? names.gym : names.localOnly).get(id);
      return { id, name: name ?? "", expiresOn, status: statusOn(expiresOn, manilaDay) };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

/**
 * The go-live import check (U21, R44): every member with a carried-over date that isn't voided,
 * by name, and how many of those dates were still active or already expired on goLiveDay, the way
 * the owner split the paper baseline. It reads the carried-over date itself, not the member's
 * expiry now, so a member who renewed since go-live still counts as the paper did. today is the
 * Manila date now, so members entered after goLiveDay are listed too.
 */
export function importReconciliation(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  goLiveDay: string,
  today: string,
) {
  const ledgers = ledgersOf(gym);
  const entries = listMembers(gym, localOnly, today).flatMap(({ id, name }) => {
    const expiresOn = ledgers.get(id)?.carriedOverExpiresOn ?? null;
    return expiresOn === null ? [] : [{ id, name, expiresOn }];
  });
  return {
    goLiveDay,
    ...importSummary(
      entries.map((entry) => entry.expiresOn),
      goLiveDay,
    ),
    entries,
  };
}

/** A member with their details, or null for an id that doesn't exist or was erased (R62). */
export function findMember(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  id: number,
): Member | null {
  const found = findDetails(gym, localOnly, id);
  if (found === null) {
    return null;
  }
  const { code, details, onlineBackup, reminders } = found;
  return {
    id,
    code,
    name: details.name,
    phone: details.phone,
    email: details.email,
    hasPhoto: details.photoFileName !== null,
    onlineBackup,
    reminders,
  };
}
