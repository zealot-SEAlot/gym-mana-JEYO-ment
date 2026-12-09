// The member routes through real HTTP, signed in as staff. Who may call them is the permission
// matrix's job (permission-matrix.test.ts); the rules for saving are in members.service.test.ts
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSENT_TEXT, manilaDate } from "@jeyos/shared";
import type Database from "better-sqlite3";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import { openTestDatabase } from "../db/test-database.ts";

// What the Register screen sends for a member who agrees to everything
const FORM = {
  name: "Ana Cruz",
  phone: "0917 123 4567",
  email: "",
  consentTextVersion: CONSENT_TEXT.version,
  storeOnGymPc: true,
  onlineBackup: true,
  reminders: true,
};

describe("member routes", () => {
  let sqlite: Database.Database;
  let server: Server;
  let baseUrl: string;
  // Lee's browser at the desk: session cookie and CSRF token
  let staff: Record<string, string>;
  // The owner's browser, for the owner-only route
  let owner: Record<string, string>;
  let photosDir: string;

  beforeEach(async () => {
    photosDir = join(mkdtempSync(join(tmpdir(), "jeyos-member-routes-test-")), "photos");
    const { db, localOnlyDb } = openTestDatabase();
    sqlite = db.$client;
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db,
      localOnlyDb,
      photosDir,
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
    const { token, csrfToken } = startSession(db, 2, new Date());
    staff = { Cookie: `__Host-jeyos-session=${token}`, "X-CSRF-Token": csrfToken };
    const ownerSession = startSession(db, 1, new Date());
    owner = {
      Cookie: `__Host-jeyos-session=${ownerSession.token}`,
      "X-CSRF-Token": ownerSession.csrfToken,
    };
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
    rmSync(join(photosDir, ".."), { recursive: true, force: true });
  });

  function call(method: string, path: string, body?: unknown, as = staff) {
    return fetch(`${baseUrl}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...as },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function register(form: object = FORM) {
    const response = await call("POST", "/members", form);
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  it("registers a member at the desk and reads them back", async () => {
    const { status, body } = await register();

    expect(status).toBe(201);
    const member = await (await call("GET", `/members/${String(body.id)}`)).json();
    expect(member).toEqual({
      id: body.id,
      code: body.code,
      name: "Ana Cruz",
      phone: "09171234567",
      email: null,
      hasPhoto: false,
      onlineBackup: true,
      reminders: true,
      // No carried-over date or renewal yet, so never active
      expiresOn: null,
      status: "expired",
    });
    // Lee's name is copied onto the member row (R50)
    expect(sqlite.prepare("SELECT entered_by_name FROM members").get()).toEqual({
      entered_by_name: "Lee",
    });
  });

  it("finds members by part of their name in either file, ignoring case, for check-in by name", async () => {
    await register({ ...FORM, name: "Ana Cruz" });
    // Declined the online backup, so her details are in the local-only file
    await register({ ...FORM, name: "Diana Reyes", onlineBackup: false, reminders: false });
    await register({ ...FORM, name: "Ben Santos" });
    const erased = await register({ ...FORM, name: "Anabel Erased" });
    sqlite.prepare("UPDATE members SET erased = 1, code = NULL WHERE id = ?").run(erased.body.id);

    const found = (await (await call("GET", "/members?name=AN")).json()) as { name: string }[];

    expect(found.map((member) => member.name)).toEqual(["Ana Cruz", "Ben Santos", "Diana Reyes"]);
    // Each one comes with its status too, so the desk sees who must renew first (R10)
    expect(found[0]).toMatchObject({ hasPhoto: false, expiresOn: null, status: "expired" });
    // A blank name finds nobody; no name at all is the whole member list (next test)
    expect(await (await call("GET", "/members?name=%20")).json()).toEqual([]);
  });

  it("lists members with each status, for today or an earlier day", async () => {
    const { body } = await register();

    const today = await call("GET", "/members");
    expect(today.status).toBe(200);
    expect(await today.json()).toEqual([
      { id: body.id, name: "Ana Cruz", expiresOn: null, status: "expired" },
    ]);
    // Before anyone registered, the list was empty
    expect(await (await call("GET", "/members?date=2020-01-01")).json()).toEqual([]);
    expect(await (await call("GET", "/members?date=yesterday")).json()).toEqual({
      error: "invalid_request",
      details: { fields: { date: ["Enter a date like 2026-11-24"] } },
    });
  });

  it("refuses a member who doesn't agree to storing data on the gym PC, naming the checkbox", async () => {
    const { status, body } = await register({ ...FORM, storeOnGymPc: false });

    expect(status).toBe(400);
    expect(body).toEqual({
      error: "invalid_request",
      details: { fields: { storeOnGymPc: ["The member must agree to this to register"] } },
    });
    expect(sqlite.prepare("SELECT count(*) AS n FROM members").get()).toEqual({ n: 0 });
  });

  it("draws each member's code as an SVG picture for the card", async () => {
    const first = await register();
    const second = await register({ ...FORM, name: "Ben Reyes" });

    const response = await call("GET", `/members/${String(first.body.id)}/qr.svg`);
    const picture = await response.text();
    const otherPicture = await (
      await call("GET", `/members/${String(second.body.id)}/qr.svg`)
    ).text();

    expect(response.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(picture).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(picture).not.toBe(otherPicture);
  });

  it.each([["999"], ["abc"]])("answers not found for member %s", async (id) => {
    const response = await call("GET", `/members/${id}`);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "member_not_found" });
  });

  describe("photos", () => {
    // A phone photo as the camera sends it: the picture's own bytes are the request body
    async function upload(id: unknown, bytes: Buffer, headers: Record<string, string> = {}) {
      return fetch(`${baseUrl}/api/members/${String(id)}/photo`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg", ...staff, ...headers },
        body: bytes,
      });
    }

    const photo = () =>
      sharp({ create: { width: 1200, height: 900, channels: 3, background: "#808080" } })
        .jpeg()
        .toBuffer();

    it("saves an uploaded photo and shows it back as a small JPEG", async () => {
      const { body } = await register();

      expect((await upload(body.id, await photo())).status).toBe(204);

      const response = await call("GET", `/members/${String(body.id)}/photo`);
      expect(response.headers.get("content-type")).toBe("image/jpeg");
      expect(await sharp(Buffer.from(await response.arrayBuffer())).metadata()).toMatchObject({
        format: "jpeg",
        width: 600,
        height: 450,
      });
      expect(await (await call("GET", `/members/${String(body.id)}`)).json()).toMatchObject({
        hasPhoto: true,
      });
    });

    it("ignores a file name sent with the photo, so ../ can't choose where it lands", async () => {
      const { body } = await register();

      await upload(body.id, await photo(), {
        "Content-Disposition": 'attachment; filename="../../setup-secret.txt"',
      });

      expect(readdirSync(join(photosDir, "..")).sort()).toEqual(["photos"]);
      expect(readdirSync(join(photosDir, "online-backup"))).toEqual([
        expect.stringMatching(/^\d+-[0-9a-f]{32}\.jpg$/) as unknown,
      ]);
    });

    it("refuses a renamed program, whatever the request says it is", async () => {
      const { body } = await register();
      const response = await upload(body.id, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(500)]));

      expect(response.status).toBe(415);
      expect(await response.json()).toEqual({ error: "not_a_photo" });
    });

    it("refuses a 12 MB upload", async () => {
      const { body } = await register();
      const response = await upload(body.id, Buffer.alloc(12 * 1024 * 1024));

      expect(response.status).toBe(413);
      expect(readdirSync(join(photosDir, ".."))).toEqual([]);
    });

    it("replaces a photo, and answers not found for a member or photo that doesn't exist", async () => {
      const { body } = await register();
      await upload(body.id, await photo());

      expect((await upload(body.id, await photo())).status).toBe(204);
      expect(readdirSync(join(photosDir, "online-backup"))).toHaveLength(1);
      expect((await upload(999, await photo())).status).toBe(404);
      const { body: other } = await register({ ...FORM, name: "Ben Reyes" });
      expect(await (await call("GET", `/members/${String(other.id)}/photo`)).json()).toEqual({
        error: "photo_not_found",
      });
    });

    it("answers not found when the photo file went missing after a power cut", async () => {
      const { body } = await register();
      await upload(body.id, await photo());
      rmSync(join(photosDir, "online-backup"), { recursive: true });

      const response = await call("GET", `/members/${String(body.id)}/photo`);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "photo_not_found" });
    });
  });

  describe("carried-over expiry", () => {
    const carryOver = (id: unknown, expiresOn: string, as = owner) =>
      call("POST", `/members/${String(id)}/carried-over-expiry`, { expiresOn }, as);

    it("lets the owner enter an existing member's expiry, which the member then shows", async () => {
      const { body } = await register();

      expect((await carryOver(body.id, "2026-10-30")).status).toBe(204);
      expect(await (await call("GET", `/members/${String(body.id)}`)).json()).toMatchObject({
        expiresOn: "2026-10-30",
      });
    });

    it("refuses a second one for the same member", async () => {
      const { body } = await register();
      await carryOver(body.id, "2026-10-30");

      const response = await carryOver(body.id, "2026-12-31");

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "already_carried_over" });
    });

    it("refuses staff, who can't make a member active without a payment", async () => {
      const { body } = await register();

      const response = await carryOver(body.id, "2026-10-30", staff);

      expect(response.status).toBe(403);
      expect(sqlite.prepare("SELECT count(*) AS n FROM carried_over_expiries").get()).toEqual({
        n: 0,
      });
    });

    it("refuses a date that isn't a real day, and a member that doesn't exist", async () => {
      const { body } = await register();
      const badDate = await carryOver(body.id, "2026-02-30");

      expect(badDate.status).toBe(400);
      expect(await badDate.json()).toEqual({
        error: "invalid_request",
        details: { fields: { expiresOn: ["Enter a date like 2026-10-30"] } },
      });
      expect((await carryOver(999, "2026-10-30")).status).toBe(404);
    });

    // U21 test scenarios: the counts by status match the entries, and import day earns ₱0
    it("checks the go-live import: counts by status match the entries, and no income", async () => {
      const ana = await register({ ...FORM, name: "Ana Cruz" });
      // Declined the online backup, so her name is in the local-only file
      const ben = await register({
        ...FORM,
        name: "Ben Santos",
        onlineBackup: false,
        reminders: false,
      });
      const carla = await register({ ...FORM, name: "Carla Diaz" });
      const dino = await register({ ...FORM, name: "Dino Reyes" });
      // Registered at the desk with no carried-over date, so not part of the import
      await register({ ...FORM, name: "Eva Lim" });
      await carryOver(ana.body.id, "2026-12-31");
      // The expiry day itself is still active (R55)
      await carryOver(ben.body.id, "2026-11-30");
      await carryOver(carla.body.id, "2026-11-29");
      // Read off the wrong line, voided, and entered again: only the right date counts
      await carryOver(dino.body.id, "2027-01-15");
      const voided = await call(
        "POST",
        "/corrections/carried-over-expiries/4/void",
        { reason: "Read the wrong line" },
        owner,
      );
      expect(voided.status).toBe(204);
      await carryOver(dino.body.id, "2026-10-15");

      const check = await call(
        "GET",
        "/members/import-reconciliation?date=2026-11-30",
        undefined,
        owner,
      );

      expect(await check.json()).toEqual({
        goLiveDay: "2026-11-30",
        stillActive: 2,
        alreadyExpired: 2,
        entries: [
          { id: ana.body.id, name: "Ana Cruz", expiresOn: "2026-12-31" },
          { id: ben.body.id, name: "Ben Santos", expiresOn: "2026-11-30" },
          { id: carla.body.id, name: "Carla Diaz", expiresOn: "2026-11-29" },
          { id: dino.body.id, name: "Dino Reyes", expiresOn: "2026-10-15" },
        ],
      });
      // Carried-over dates are not payments, so the import day's report shows ₱0 (R44)
      const today = manilaDate(new Date());
      const report = (await (await call("GET", `/reports/daily?date=${today}`)).json()) as {
        income: { membershipCentavos: number };
      };
      expect(report.income.membershipCentavos).toBe(0);
    });

    it("needs a go-live day for the import check", async () => {
      const response = await call("GET", "/members/import-reconciliation", undefined, owner);

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_request" });
    });
  });

  describe("edits, codes, and erasure (U8)", () => {
    const member = async (id: unknown, as = staff) =>
      (await call("GET", `/members/${String(id)}`, undefined, as)).json() as Promise<
        Record<string, unknown>
      >;

    it("lets staff change the phone, refuses them a new name, and lets the owner rename", async () => {
      const { body } = await register();
      const path = `/members/${String(body.id)}`;

      expect((await call("PATCH", path, { phone: "0918 765 4321" })).status).toBe(204);
      const refused = await call("PATCH", path, { name: "Ana Santos" });
      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual({ error: "name_needs_owner" });
      expect((await call("PATCH", path, { name: "Ana Santos" }, owner)).status).toBe(204);

      expect(await member(body.id)).toMatchObject({ name: "Ana Santos", phone: "09187654321" });
      expect((await call("PATCH", path, { phone: "12" })).status).toBe(400);
      expect((await call("PATCH", "/members/999", { phone: "0918 765 4321" })).status).toBe(404);
    });

    it("records a new backup answer and moves the details to the local-only file", async () => {
      const { body } = await register();

      const response = await call("POST", `/members/${String(body.id)}/consents`, {
        consentTextVersion: CONSENT_TEXT.version,
        onlineBackup: false,
        reminders: false,
      });

      expect(response.status).toBe(204);
      expect(await member(body.id)).toMatchObject({ onlineBackup: false, reminders: false });
      expect(sqlite.prepare("SELECT count(*) AS n FROM member_details").get()).toEqual({ n: 0 });
    });

    it("replaces a lost card's code, so the card screen draws a different QR code", async () => {
      const { body } = await register();
      const qr = async () => (await call("GET", `/members/${String(body.id)}/qr.svg`)).text();
      const before = await qr();

      expect((await call("POST", `/members/${String(body.id)}/code`)).status).toBe(204);

      expect(await qr()).not.toBe(before);
      expect((await member(body.id)).code).not.toBe(body.code);
      expect((await call("POST", "/members/999/code")).status).toBe(404);
    });

    it("lets the owner replace every code, and refuses staff", async () => {
      await register();
      await register({ ...FORM, name: "Ben Reyes" });

      expect((await call("POST", "/members/codes", undefined, staff)).status).toBe(403);
      const response = await call("POST", "/members/codes", undefined, owner);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ replaced: 2 });
    });

    it("lets the owner erase a member, refuses staff, and needs a reason", async () => {
      const { body } = await register();
      const path = `/members/${String(body.id)}/erasure`;

      expect((await call("POST", path, { reason: "Asked in writing" }, staff)).status).toBe(403);
      expect((await call("POST", path, { reason: " " }, owner)).status).toBe(400);
      expect((await call("POST", path, { reason: "Asked in writing" }, owner)).status).toBe(204);

      expect((await call("GET", `/members/${String(body.id)}`)).status).toBe(404);
      expect((await call("POST", path, { reason: "Again" }, owner)).status).toBe(404);
      expect((await call("POST", "/members/abc/erasure", { reason: "x" }, owner)).status).toBe(404);
    });
  });
});
