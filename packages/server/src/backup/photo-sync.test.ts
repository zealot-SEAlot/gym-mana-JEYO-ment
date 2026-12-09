// The photo mirror and the photo restore (U16 step 3, U8, R8, R62), with real members, real
// photo files, and a folder standing in for the bucket.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSENT_TEXT, editMemberSchema, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { eraseMember } from "../members/erasure.ts";
import { changeConsents, editMember } from "../members/member-edits.ts";
import { registerMember } from "../members/members.service.ts";
import { folderFor, saveMemberPhoto } from "../members/photos.ts";
import { folderStore } from "./object-store.ts";
import type { ObjectStore } from "./object-store.ts";
import { PHOTO_PREFIX, restorePhotos, syncPhotos } from "./photo-sync.ts";

const NOW = new Date("2026-12-07T02:00:00.000Z");
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };

describe("photo backup", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let root: string;
  let photosDir: string;
  let bucket: ObjectStore;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
    root = mkdtempSync(join(tmpdir(), "jeyos-photo-sync-test-"));
    photosDir = join(root, "photos");
    bucket = folderStore(join(root, "bucket"));
  });

  afterEach(() => {
    sqlite.close();
    localOnly.$client.close();
    rmSync(root, { recursive: true, force: true });
  });

  function register(name: string, onlineBackup: boolean) {
    const form = registerMemberSchema.parse({
      name,
      phone: "0917 555 0101",
      email: "zed.unique@example.com",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup,
      reminders: false,
    });
    const { id } = registerMember(gym, localOnly, form, OWNER, NOW);
    saveMemberPhoto(gym, localOnly, photosDir, id, Buffer.from(`${name}'s face`), OWNER, NOW);
    return id;
  }

  const sync = () => syncPhotos(bucket, folderFor(photosDir, true));
  const photosInBucket = async () =>
    (await bucket.list(PHOTO_PREFIX)).map((key) => key.slice(PHOTO_PREFIX.length));

  it("uploads the photos of members who agreed, and never those of a member who declined", async () => {
    const ana = register("Ana Cruz", true);
    register("Zed Unique", false);

    expect(await sync()).toEqual({ uploaded: 1, deleted: 0 });

    const [only] = readdirSync(folderFor(photosDir, true));
    expect(await photosInBucket()).toEqual([only]);
    expect(only!.startsWith(`${String(ana)}-`)).toBe(true);
    expect(new TextDecoder().decode(await bucket.get(PHOTO_PREFIX + only!))).toBe(
      "Ana Cruz's face",
    );
    // Already there, so nothing is sent again
    expect(await sync()).toEqual({ uploaded: 0, deleted: 0 });
  });

  it("after an erasure, the member's photos are gone from the bucket", async () => {
    const ana = register("Ana Cruz", true);
    register("Ben Reyes", true);
    await sync();

    eraseMember(gym, localOnly, photosDir, ana, "Asked in writing", OWNER, NOW);

    expect(await sync()).toEqual({ uploaded: 0, deleted: 1 });
    const left = await photosInBucket();
    expect(left).toHaveLength(1);
    expect(left.some((name) => name.startsWith(`${String(ana)}-`))).toBe(false);
  });

  it("replaces a replaced photo, and removes the photo of a member who withdrew the backup", async () => {
    const ana = register("Ana Cruz", true);
    const ben = register("Ben Reyes", true);
    await sync();

    saveMemberPhoto(gym, localOnly, photosDir, ana, Buffer.from("a newer face"), OWNER, NOW);
    changeConsents(
      gym,
      localOnly,
      photosDir,
      ben,
      { consentTextVersion: CONSENT_TEXT.version, reminders: false, onlineBackup: false },
      OWNER,
      NOW,
    );

    expect(await sync()).toEqual({ uploaded: 1, deleted: 2 });
    expect(await photosInBucket()).toEqual(readdirSync(folderFor(photosDir, true)));
    expect(
      new TextDecoder().decode(await bucket.get(PHOTO_PREFIX + (await photosInBucket())[0]!)),
    ).toBe("a newer face");
  });

  it("leaves no name, phone, email, or photo of a declined member in the file Litestream copies", () => {
    const zed = register("Zed Unique", false);
    editMember(gym, localOnly, zed, editMemberSchema.parse({ phone: "0917 555 0199" }), OWNER, NOW);
    const photo = readdirSync(folderFor(photosDir, false))[0]!;

    // Every value in every table of the gym database, as one text
    const everything = (
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
        name: string;
      }[]
    )
      .map(({ name }) => JSON.stringify(sqlite.prepare(`SELECT * FROM "${name}"`).all()))
      .join("\n");

    for (const personal of ["Zed Unique", "09175550101", "09175550199", "zed.unique", photo]) {
      expect(everything).not.toContain(personal);
    }
    // The search does find a member who agreed, so an empty search can't pass by mistake
    register("Ana Cruz", true);
    expect(JSON.stringify(sqlite.prepare("SELECT * FROM member_details").all())).toContain(
      "Ana Cruz",
    );
  });

  it("restores every photo from the bucket, skipping ones already there and keys it didn't make", async () => {
    register("Ana Cruz", true);
    register("Ben Reyes", true);
    await sync();
    const names = await photosInBucket();
    await bucket.put(`${PHOTO_PREFIX}x/7-${"a".repeat(32)}.jpg`, Buffer.from("no"));
    await bucket.put(`${PHOTO_PREFIX}notes.txt`, Buffer.from("no"));

    // A replacement PC: an empty photos folder, then one photo already copied by hand
    const fresh = join(root, "new-pc", "photos", "online-backup");
    expect(await restorePhotos(bucket, fresh)).toBe(2);
    expect(readdirSync(fresh).sort()).toEqual(names);
    writeFileSync(join(fresh, names[0]!), "kept");
    rmSync(join(fresh, names.at(-1)!));

    expect(await restorePhotos(bucket, fresh)).toBe(1);
    expect(readFileSync(join(fresh, names[0]!), "utf8")).toBe("kept");
  });
});
