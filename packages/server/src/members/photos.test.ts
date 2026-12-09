// Test pictures are drawn here with sharp, not stored as files: CI refuses image files outside
// e2e/fixtures, and a drawn picture shows exactly what each test feeds in
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { findMember, registerMember } from "./members.service.ts";
import { deleteMemberPhotos, memberPhotoPath, preparePhoto, saveMemberPhoto } from "./photos.ts";

// Lee at the desk, staff account 2 (each test adds the account)
const STAFF = { accountId: 2, displayName: "Lee" };
const NOW = new Date("2026-11-24T02:00:00.000Z");

// A plain grey picture of the given size, ready to save as any format
function picture(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: { r: 120, g: 120, b: 120 } } });
}

describe("preparePhoto", () => {
  it("shrinks a big phone photo to fit 600 pixels and saves it as JPEG", async () => {
    const saved = await preparePhoto(await picture(4000, 3000).jpeg().toBuffer());

    expect(await sharp(saved!).metadata()).toMatchObject({
      format: "jpeg",
      width: 600,
      height: 450,
    });
  });

  it("turns a PNG or WebP into JPEG, and leaves a small picture its own size", async () => {
    for (const upload of [
      await picture(200, 300).png().toBuffer(),
      await picture(200, 300).webp().toBuffer(),
    ]) {
      expect(await sharp((await preparePhoto(upload))!).metadata()).toMatchObject({
        format: "jpeg",
        width: 200,
        height: 300,
      });
    }
  });

  it("stands a sideways phone photo upright and drops the phone's details", async () => {
    // Taken with the phone on its side: stored 400 wide, with a tag saying "turn 90 degrees"
    const upload = await picture(400, 200)
      .jpeg()
      .withExif({ IFD0: { Make: "TestPhone", Model: "X1" } })
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const saved = await sharp((await preparePhoto(upload))!).metadata();

    expect(saved).toMatchObject({ width: 200, height: 400 });
    // No EXIF at all, so no camera model, date, or GPS location
    expect(saved.exif).toBeUndefined();
  });

  it.each([
    // A Windows program starts with MZ, whatever its file name says
    ["a renamed program", Buffer.concat([Buffer.from("MZ"), Buffer.alloc(1000)])],
    // An SVG can carry scripts, and nobody's camera makes one
    [
      "an SVG picture",
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'),
    ],
    ["plain text", Buffer.from("not a picture")],
    ["an empty upload", Buffer.alloc(0)],
  ])("refuses %s", async (_label, upload) => {
    expect(await preparePhoto(upload)).toBeNull();
  });

  it("refuses a JPEG cut off halfway through", async () => {
    const whole = await picture(800, 600).jpeg().toBuffer();

    expect(await preparePhoto(whole.subarray(0, whole.length / 2))).toBeNull();
  });
});

describe("saveMemberPhoto", () => {
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let photosDir: string;
  // What preparePhoto handed back; the bytes don't matter here
  const jpeg = Buffer.from("a prepared JPEG");

  beforeEach(() => {
    ({ db: gym, localOnlyDb: localOnly } = openTestDatabase());
    gym.$client.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    photosDir = join(mkdtempSync(join(tmpdir(), "jeyos-photos-test-")), "photos");
  });

  afterEach(() => {
    gym.$client.close();
    localOnly.$client.close();
    rmSync(join(photosDir, ".."), { recursive: true, force: true });
  });

  function register(onlineBackup: boolean) {
    const form = registerMemberSchema.parse({
      name: "Ana Cruz",
      phone: "09171234567",
      email: "",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup,
      reminders: false,
    });
    return registerMember(gym, localOnly, form, { accountId: 1, displayName: "Jeyo" }, new Date())
      .id;
  }

  const save = (id: number, bytes = jpeg) =>
    saveMemberPhoto(gym, localOnly, photosDir, id, bytes, STAFF, NOW);

  it("saves the photo under a name the server made, in the online-backup folder", () => {
    const id = register(true);

    expect(save(id)).toBe("saved");

    const [fileName] = readdirSync(join(photosDir, "online-backup"));
    // The member's id first, so an erasure finds every file of theirs (R62)
    expect(fileName).toMatch(new RegExp(`^${String(id)}-[0-9a-f]{32}\\.jpg$`));
    expect(memberPhotoPath(gym, localOnly, photosDir, id)).toBe(
      join(photosDir, "online-backup", fileName!),
    );
    expect(readFileSync(memberPhotoPath(gym, localOnly, photosDir, id)!)).toEqual(jpeg);
    expect(findMember(gym, localOnly, id)?.hasPhoto).toBe(true);
  });

  it("keeps the photo of a member who declined the online backup out of the backed-up folder", () => {
    const id = register(false);

    save(id);

    expect(readdirSync(photosDir)).toEqual(["local-only"]);
    expect(localOnly.$client.prepare("SELECT photo_file_name FROM member_details").get()).toEqual({
      photo_file_name: expect.stringMatching(/\.jpg$/) as unknown,
    });
  });

  it("replaces a photo, deletes the old file, and logs both file names apart (R59)", () => {
    const id = register(true);
    save(id);
    const [first] = readdirSync(join(photosDir, "online-backup"));

    expect(save(id, Buffer.from("a newer JPEG"))).toBe("saved");

    const [second] = readdirSync(join(photosDir, "online-backup"));
    expect(second).not.toBe(first);
    expect(readFileSync(memberPhotoPath(gym, localOnly, photosDir, id)!).toString()).toBe(
      "a newer JPEG",
    );
    expect(
      gym.$client
        .prepare(
          "SELECT a.action, a.account_name, p.field, p.before, p.after FROM audit_personal_values p JOIN audit_log a ON a.id = p.audit_log_id ORDER BY p.id",
        )
        .all(),
    ).toEqual([
      { action: "member_edit", account_name: "Lee", field: "photo", before: null, after: first },
      { action: "member_edit", account_name: "Lee", field: "photo", before: first, after: second },
    ]);
  });

  it("answers not found for a member who doesn't exist", () => {
    expect(save(999)).toBe("member_not_found");
    expect(existsSync(photosDir)).toBe(false);
  });

  it("keeps the old photo and leaves no new file when the save fails", () => {
    const id = register(true);
    save(id);
    const [first] = readdirSync(join(photosDir, "online-backup"));
    // An audit row can't be written outside a transaction, so this fails like a full disk would
    gym.$client.exec("DROP TABLE audit_personal_values");

    expect(() => save(id, Buffer.from("never saved"))).toThrow();

    expect(readdirSync(join(photosDir, "online-backup"))).toEqual([first]);
    expect(readFileSync(memberPhotoPath(gym, localOnly, photosDir, id)!)).toEqual(jpeg);
  });

  it("leaves the member without a photo when the disk refuses the file", () => {
    const id = register(true);
    // A file where the photos folder should be, so the folder can't be made
    writeFileSync(photosDir, "in the way");

    expect(() => save(id)).toThrow();
    expect(findMember(gym, localOnly, id)?.hasPhoto).toBe(false);
    expect(memberPhotoPath(gym, localOnly, photosDir, id)).toBeNull();
  });
});

describe("deleteMemberPhotos", () => {
  it("deletes only that member's files, in both folders, including ones no row points at", () => {
    const photosDir = mkdtempSync(join(tmpdir(), "jeyos-photos-delete-test-"));
    for (const [folder, name] of [
      ["online-backup", "7-aa.jpg"],
      ["local-only", "7-bb.jpg"],
      ["online-backup", "70-cc.jpg"],
      ["local-only", "17-dd.jpg"],
    ] as const) {
      mkdirSync(join(photosDir, folder), { recursive: true });
      writeFileSync(join(photosDir, folder, name), "a face");
    }

    deleteMemberPhotos(photosDir, 7);

    expect(readdirSync(join(photosDir, "online-backup"))).toEqual(["70-cc.jpg"]);
    expect(readdirSync(join(photosDir, "local-only"))).toEqual(["17-dd.jpg"]);
    rmSync(photosDir, { recursive: true });
    // No photos folder yet: nothing to delete
    expect(() => {
      deleteMemberPhotos(photosDir, 7);
    }).not.toThrow();
  });
});
