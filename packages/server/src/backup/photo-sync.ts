// Member photos in the cloud backup (U16 step 3, KTD13, R8, R62). Litestream copies only the
// database, so the app copies the photos itself: the bucket's photo folder mirrors
// photos/online-backup. Photos of members who declined the backup live in photos/local-only,
// which is never read here.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { ObjectStore } from "./object-store.ts";

// Under the replica prefix, next to Litestream's copy, so only the gym PC's key and the
// owner's restore key can reach them, never the hosted service's (KTD13)
export const PHOTO_PREFIX = "replica/photos/";

// The names saveMemberPhoto gives (members/photos.ts). Anything else in the bucket is not a photo
// this app made, so a restore never writes it to disk
const PHOTO_NAME = /^\d+-[0-9a-f]{32}\.jpg$/;

function photosIn(folder: string): string[] {
  return existsSync(folder) ? readdirSync(folder).filter((name) => PHOTO_NAME.test(name)) : [];
}

/**
 * Makes the bucket's photos match the folder: uploads each photo the bucket lacks and deletes each
 * bucket photo whose file is gone. A photo is never changed in place, since a replaced photo gets
 * a new name, so names are enough. Deleting covers erased members, replaced photos, and members
 * who withdrew the backup (U8 moves their photo to photos/local-only). A deleted photo's old
 * version stays in the bucket for 14 days, then the bucket's lifecycle rule removes it (KTD13).
 */
export async function syncPhotos(
  store: ObjectStore,
  onlineBackupFolder: string,
): Promise<{ uploaded: number; deleted: number }> {
  const local = photosIn(onlineBackupFolder);
  const inBucket = (await store.list(PHOTO_PREFIX)).map((key) => key.slice(PHOTO_PREFIX.length));
  const toUpload = local.filter((name) => !inBucket.includes(name));
  const toDelete = inBucket.filter((name) => !local.includes(name));
  for (const name of toUpload) {
    // Read just before the upload, so a photo deleted meanwhile is skipped, not an error
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(onlineBackupFolder, name));
    } catch {
      continue;
    }
    await store.put(PHOTO_PREFIX + name, bytes);
  }
  for (const name of toDelete) {
    await store.delete(PHOTO_PREFIX + name);
  }
  return { uploaded: toUpload.length, deleted: toDelete.length };
}

/**
 * For a restore onto a replacement PC (ops/BACKUP-RESTORE.md): downloads every photo in the bucket
 * into photos/online-backup, skipping any already there. Returns how many it wrote.
 */
export async function restorePhotos(
  store: ObjectStore,
  onlineBackupFolder: string,
): Promise<number> {
  mkdirSync(onlineBackupFolder, { recursive: true });
  const have = new Set(photosIn(onlineBackupFolder));
  let written = 0;
  for (const key of await store.list(PHOTO_PREFIX)) {
    const name = key.slice(PHOTO_PREFIX.length);
    if (!PHOTO_NAME.test(name) || have.has(name)) {
      continue;
    }
    const bytes = await store.get(key);
    if (bytes !== null) {
      writeFileSync(join(onlineBackupFolder, name), bytes);
      written += 1;
    }
  }
  return written;
}
