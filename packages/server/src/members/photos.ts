// Member photos (R8, R14, KTD2). The desk uploads the camera's picture; the server keeps only a
// small JPEG it made itself, so nothing the phone put in the file reaches the photos folder.
// Photos of members who declined the online backup go in their own folder, which the cloud
// backup (U16) leaves out, the same way their details live in the local-only file (KTD13).
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { memberDetails } from "@jeyos/domain";
import { eq } from "drizzle-orm";
import sharp from "sharp";

import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { findDetails, saveMemberEdit } from "./members.service.ts";

/** Bigger uploads are refused before they are read in full. A phone photo is usually 2 to 6 MB */
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

// The door and desk screens show a face, not a poster. 600 pixels is sharp on a tablet and
// keeps each saved photo around 50 KB
const SIDE = 600;

// What a phone camera or a browser's file picker gives. Decided from the file's own bytes, so a
// program renamed to photo.jpg is refused (KTD2)
const ACCEPTED = new Set(["jpeg", "png", "webp"]);

/**
 * Checks the upload is really a picture and returns the JPEG to save, or null when it isn't one.
 * Turns the picture upright using the camera's rotation tag, then saves a fresh JPEG with no
 * metadata, so the phone's location and model never reach the gym PC's disk or the backup.
 * side is the longest edge to keep: a face needs 600 pixels, a receipt's small print more (U23).
 */
export async function preparePhoto(upload: Buffer, side = SIDE): Promise<Buffer | null> {
  try {
    // limitInputPixels refuses a small file that would unpack into a huge picture and fill memory.
    // Inside the try: sharp refuses an empty upload as soon as it is handed one
    const image = sharp(upload, { limitInputPixels: 120_000_000 });
    const { format } = await image.metadata();
    if (!ACCEPTED.has(format)) {
      return null;
    }
    return await image
      .rotate()
      .resize(side, side, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    // sharp couldn't read it: not a picture, or a broken one
    return null;
  }
}

// photos/online-backup is copied to the cloud backup (U16); photos/local-only never is
export function folderFor(photosDir: string, onlineBackup: boolean): string {
  return join(photosDir, onlineBackup ? "online-backup" : "local-only");
}

/**
 * Saves a JPEG from preparePhoto as the member's photo, at registration or later to replace one
 * (R59). Each save is a member_edit with the old and new file names as personal values, which an
 * erasure blanks (KTD9, R62). The old file is deleted once the new one is saved.
 *
 * The file name is made here, never taken from the upload, so a name like ../../server.key in
 * the request can't choose where the file lands (KTD2). It starts with the member's id, so an
 * erasure finds every photo of theirs, even one a power cut left behind: the new file is written
 * before the row points at it, so a power cut can leave an extra file, never a missing photo.
 *
 * Everything here is synchronous, so a second upload for the same member can't run in between:
 * the server handles one request's synchronous work at a time.
 */
export function saveMemberPhoto(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  photosDir: string,
  id: number,
  jpeg: Buffer,
  by: Pick<SignedIn, "accountId" | "displayName">,
  now: Date,
): "saved" | "member_not_found" {
  const found = findDetails(gym, localOnly, id);
  if (found === null) {
    return "member_not_found";
  }
  const folder = folderFor(photosDir, found.onlineBackup);
  const fileName = `${String(id)}-${randomBytes(16).toString("hex")}.jpg`;
  const before = found.details.photoFileName;
  mkdirSync(folder, { recursive: true });
  // "wx" refuses to overwrite a file, though a random name never repeats in practice
  writeFileSync(join(folder, fileName), jpeg, { flag: "wx" });
  try {
    saveMemberEdit(gym, found, id, by, now, [{ field: "photo", before, after: fileName }], () => {
      found.file
        .update(memberDetails)
        .set({ photoFileName: fileName })
        .where(eq(memberDetails.memberId, id))
        .run();
    });
  } catch (error) {
    // Nothing saved: the member keeps the photo they had
    rmSync(join(folder, fileName), { force: true });
    throw error;
  }
  if (before !== null) {
    rmSync(join(folder, before), { force: true });
  }
  return "saved";
}

/**
 * Deletes every photo file of the member in both folders, for an erasure (R62). Their files start
 * with their id (saveMemberPhoto), so this finds any a power cut left behind too.
 */
export function deleteMemberPhotos(photosDir: string, id: number): void {
  for (const folder of [folderFor(photosDir, true), folderFor(photosDir, false)]) {
    for (const name of existsSync(folder) ? readdirSync(folder) : []) {
      if (name.startsWith(`${String(id)}-`)) {
        rmSync(join(folder, name));
      }
    }
  }
}

/** The full path of the member's photo file, or null when they have none or don't exist. */
export function memberPhotoPath(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  photosDir: string,
  id: number,
): string | null {
  const found = findDetails(gym, localOnly, id);
  if (found?.details.photoFileName == null) {
    return null;
  }
  return join(folderFor(photosDir, found.onlineBackup), found.details.photoFileName);
}
