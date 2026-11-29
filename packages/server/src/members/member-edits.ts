// Changing a member after registration (R8, R9, R59, U8): contact details, the name (owner only),
// the consent answers, and the QR code. Photo replacement is in photos.ts and erasure in erasure.ts.
// Every change of a personal value gets a member_edit audit row whose old and new values go in
// audit_personal_values, so an erasure can blank them later (KTD9, R62).
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";

import { consents, memberDetails, members } from "@jeyos/domain";
import type { ConsentChange, EditMember } from "@jeyos/shared";
import { manilaDate } from "@jeyos/shared";
import { and, eq } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { enteredNow } from "../db/record-columns.ts";
import { newMemberCode } from "./codes.ts";
import { auditMemberEdit, findDetails } from "./members.service.ts";
import { folderFor } from "./photos.ts";

type By = Pick<SignedIn, "accountId" | "displayName">;

/**
 * Saves the fields of form that differ from what is on file (R59). Staff may change the phone and
 * email; a new name needs the owner, so it is refused for staff and nothing is saved.
 */
export function editMember(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  id: number,
  form: EditMember,
  by: Pick<SignedIn, "accountId" | "displayName" | "role">,
  now: Date,
): "saved" | "member_not_found" | "name_needs_owner" {
  const found = findDetails(gym, localOnly, id);
  if (found === null) {
    return "member_not_found";
  }
  const changed = (["name", "phone", "email"] as const).flatMap((field) => {
    const after = form[field];
    return after === undefined || after === found.details[field]
      ? []
      : [{ field, before: found.details[field], after }];
  });
  if (changed.some(({ field }) => field === "name") && by.role !== "owner") {
    return "name_needs_owner";
  }
  if (changed.length === 0) {
    return "saved";
  }
  gym.transaction(() => {
    auditMemberEdit(gym, id, by, now, changed);
    // Last: in the local-only file this saves on its own, so it must come after everything that
    // can still fail (the same order as registerMember)
    found.file
      .update(memberDetails)
      .set(Object.fromEntries(changed.map(({ field, after }) => [field, after])))
      .where(eq(memberDetails.memberId, id))
      .run();
  });
  return "saved";
}

/**
 * Records a member's new consent answers (R8) as a new consent row, which names who entered it and
 * when, so the row itself is the record of the change. A changed online-backup answer moves the
 * member's details to the other database file and their photo to the other folder (KTD13).
 *
 * Whatever fails part-way, the details and the face are never in the backed-up file or folder
 * without a saved "yes": going local-only, they leave inside the transaction, before the "no" is
 * saved; going online, they arrive in the gym file with the "yes", and the local-only copy and the
 * photo move only after it is saved. A copy left behind can only be in the local-only file, which
 * nothing reads (findDetails reads the file the newest answer names) and erasure deletes.
 */
export function changeConsents(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  photosDir: string,
  id: number,
  answers: ConsentChange,
  by: By,
  now: Date,
): "saved" | "member_not_found" {
  const found = findDetails(gym, localOnly, id);
  if (found === null) {
    return "member_not_found";
  }
  const moving = answers.onlineBackup !== found.onlineBackup;
  const { details } = found;
  // A photo file a power cut lost has nothing to move; the member already shows no photo
  const movePhoto = () => {
    const from = join(folderFor(photosDir, found.onlineBackup), details.photoFileName ?? "");
    if (details.photoFileName !== null && existsSync(from)) {
      const to = folderFor(photosDir, answers.onlineBackup);
      mkdirSync(to, { recursive: true });
      renameSync(from, join(to, details.photoFileName));
    }
  };

  gym.transaction(() => {
    gym
      .insert(consents)
      .values({ ...enteredNow(by, now), memberId: id, storeOnGymPc: true, ...answers })
      .run();
    if (moving && answers.onlineBackup) {
      gym.insert(memberDetails).values(details).run();
    } else if (moving) {
      gym.delete(memberDetails).where(eq(memberDetails.memberId, id)).run();
      // Overwrites a copy an earlier move left behind
      localOnly
        .insert(memberDetails)
        .values(details)
        .onConflictDoUpdate({ target: memberDetails.memberId, set: details })
        .run();
      movePhoto();
    }
  });
  if (moving && answers.onlineBackup) {
    movePhoto();
    localOnly.delete(memberDetails).where(eq(memberDetails.memberId, id)).run();
  }
  return "saved";
}

// One member's new code and its audit row, inside the caller's transaction. The code itself isn't
// logged: the old one is useless once replaced, and the new one is a secret (R53)
function replaceCodeIn(
  gym: GymDatabase,
  id: number,
  by: By,
  now: Date,
  reason: string | undefined,
): boolean {
  const replaced = gym
    .update(members)
    .set({ code: newMemberCode() })
    .where(and(eq(members.id, id), eq(members.erased, false)))
    .returning({ id: members.id })
    .get();
  if (replaced === undefined) {
    return false;
  }
  writeAudit(gym, {
    tableName: "members",
    rowId: id,
    action: "member_edit",
    account: { id: by.accountId, displayName: by.displayName },
    recordManilaDate: manilaDate(now),
    reason,
    after: { code: "replaced" },
  });
  return true;
}

/**
 * Gives a member a new QR code for a lost or shared card (R9). The old code is overwritten, so the
 * door now answers it as an invalid code, and the card screen draws the new one.
 */
export function replaceCode(gym: GymDatabase, id: number, by: By, now: Date): boolean {
  return gym.transaction(() => replaceCodeIn(gym, id, by, now, undefined));
}

/**
 * The owner's answer to an exposed online copy (R9, KTD13): every member who isn't erased gets a
 * new code in one transaction, and every old card stops working at once. Returns how many.
 * Each member then needs a new card, printed from their member page.
 */
export function replaceEveryCode(gym: GymDatabase, by: By, now: Date): number {
  return gym.transaction(() => {
    const ids = gym.select({ id: members.id }).from(members).where(eq(members.erased, false)).all();
    for (const { id } of ids) {
      replaceCodeIn(gym, id, by, now, "Every member's code replaced");
    }
    return ids.length;
  });
}
