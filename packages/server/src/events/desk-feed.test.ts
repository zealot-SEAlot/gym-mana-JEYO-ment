// The live desk feed through real HTTP: the door tablet scans, and Lee's desk listens. Who may
// open the feed at all is the permission matrix's job (permission-matrix.test.ts)
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { devices } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type { DoorEvent } from "@jeyos/shared";
import type Database from "better-sqlite3";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.ts";
import { hashToken, randomToken, startSession } from "../auth/sessions.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { registerMember } from "../members/members.service.ts";
import { preparePhoto, saveMemberPhoto } from "../members/photos.ts";

const OWNER = { accountId: 1, displayName: "Jeyo" };

// One message from the stream: its event name ("message" unless named), its ID, and its data
type Message = { event: string; id: string | undefined; data: string };

describe("desk feed", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let server: Server;
  let baseUrl: string;
  let folder: string;
  let staff: Record<string, string>;
  let door: Record<string, string>;
  let ana: { id: number; code: string };
  // Feeds a test opened, closed after it so the server can stop
  let open: AbortController[];

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-desk-feed-test-"));
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: localOnly,
      photosDir: join(folder, "photos"),
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;

    const session = startSession(gym, 2, new Date());
    staff = { Cookie: `__Host-jeyos-session=${session.token}` };
    const token = randomToken();
    const csrfToken = randomToken();
    gym
      .insert(devices)
      .values({ tokenHash: hashToken(token), csrfToken, pairedAt: new Date().toISOString() })
      .run();
    door = { Cookie: `__Host-jeyos-device=${token}`, "X-CSRF-Token": csrfToken };

    const aMinuteAgo = new Date(Date.now() - 60_000);
    const form = registerMemberSchema.parse({
      name: "Ana Cruz",
      phone: "09171234567",
      email: "",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup: true,
      reminders: false,
    });
    ana = registerMember(gym, localOnly, form, OWNER, aMinuteAgo);
    carryOverExpiry(gym, ana.id, "2099-12-31", OWNER, aMinuteAgo);
    open = [];
  });

  afterEach(async () => {
    vi.useRealTimers();
    for (const feed of open) {
      feed.abort();
    }
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    sqlite.close();
    rmSync(folder, { recursive: true, force: true });
  });

  async function scan(scannedValue: string) {
    await fetch(`${baseUrl}/api/check-ins/scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...door },
      body: JSON.stringify({ scannedValue }),
    });
  }

  /**
   * Opens the feed as Lee and returns a reader of its messages, skipping the "still here" lines
   * and the approvals list every feed starts with, which approvals.routes.test.ts reads.
   */
  async function openFeed(headers: Record<string, string> = {}, query = "") {
    const controller = new AbortController();
    open.push(controller);
    const response = await fetch(`${baseUrl}/api/desk-feed${query}`, {
      headers: { ...staff, ...headers },
      signal: controller.signal,
    });
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    async function next(): Promise<Message | "closed"> {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const lines = buffer.slice(0, end).split("\n");
          buffer = buffer.slice(end + 2);
          const field = (name: string) =>
            lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
          if (field("data") !== undefined && field("event") !== "approvals") {
            return { event: field("event") ?? "message", id: field("id"), data: field("data")! };
          }
          continue;
        }
        const { value, done } = await reader.read();
        if (done) {
          return "closed";
        }
        buffer += value;
      }
    }
    return { response, next };
  }

  const eventOf = (message: Message | "closed") =>
    JSON.parse((message as Message).data) as DoorEvent;

  it("sends each scan to the desk as it happens, accepted and rejected, numbered in order", async () => {
    const jpeg = await preparePhoto(
      await sharp({ create: { width: 40, height: 40, channels: 3, background: "#808080" } })
        .jpeg()
        .toBuffer(),
    );
    saveMemberPhoto(gym, localOnly, join(folder, "photos"), ana.id, jpeg!, OWNER, new Date());
    const feed = await openFeed();
    expect(feed.response.headers.get("Content-Type")).toMatch(/^text\/event-stream/);

    await scan(ana.code);
    await scan("<img src=x onerror=alert(1)>");

    const accepted = await feed.next();
    // AE2: the desk gets the member and their photo too, through the guarded photo route
    expect(eventOf(accepted)).toMatchObject({
      accepted: true,
      reason: null,
      memberId: ana.id,
      name: "Ana Cruz",
      hasPhoto: true,
    });
    const rejected = await feed.next();
    expect((rejected as Message).id).toBe(String(eventOf(accepted).id + 1));
    // The scanned value arrives as plain characters inside JSON, for the screen to show as text
    expect(eventOf(rejected)).toMatchObject({
      accepted: false,
      reason: "invalid_code",
      memberId: null,
      name: null,
      scannedValue: "<img src=x o",
      overridden: false,
    });
  });

  it("starts from now when the desk gives no ID, and resumes after the last ID it saw without repeats", async () => {
    await scan("before the desk opened");
    const first = await openFeed();
    await scan(ana.code);
    const seen = eventOf(await first.next());

    // The desk loses its connection; two scans happen meanwhile
    await scan(ana.code);
    await scan("nonsense");
    const again = await openFeed({ "Last-Event-ID": String(seen.id) });

    expect([eventOf(await again.next()), eventOf(await again.next())]).toMatchObject([
      { id: seen.id + 1, reason: "already_used_today", name: "Ana Cruz" },
      { id: seen.id + 2, reason: "invalid_code" },
    ]);
    // The screen's first connection names the ID with ?after=, which works the same way
    const fromQuery = await openFeed({}, `?after=${seen.id + 1}`);
    expect(eventOf(await fromQuery.next())).toMatchObject({ id: seen.id + 2 });
  });

  it("lists today's scans for the desk to load first, marking a rejection already overridden", async () => {
    await scan(ana.code);
    await scan(ana.code);
    const { id } = sqlite.prepare("SELECT id FROM rejections").get() as { id: number };
    const session = startSession(gym, 2, new Date());
    await fetch(`${baseUrl}/api/check-ins/overrides`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `__Host-jeyos-session=${session.token}`,
        "X-CSRF-Token": session.csrfToken,
      },
      body: JSON.stringify({ rejectionId: id }),
    });

    const today = (await (
      await fetch(`${baseUrl}/api/desk-feed/today`, { headers: staff })
    ).json()) as DoorEvent[];

    expect(today).toMatchObject([
      { accepted: true, name: "Ana Cruz", rejectionId: null },
      { accepted: false, reason: "already_used_today", rejectionId: id, overridden: true },
    ]);
  });

  it("closes the feed of a staff account that is disabled", async () => {
    const feed = await openFeed();

    // What disabling Lee does to her sessions (staff.ts)
    sqlite.exec("UPDATE accounts SET disabled = 1 WHERE id = 2");
    await scan(ana.code);

    expect(await feed.next()).toMatchObject({ event: "signed_out" });
    expect(await feed.next()).toBe("closed");
  });

  it("pauses an idle desk once its session times out, though the feed stayed open", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const feed = await openFeed();
    const lastActive = () =>
      sqlite.prepare("SELECT last_active_at FROM sessions WHERE account_id = 2").get();
    const before = lastActive();

    await scan(ana.code);
    await feed.next();
    // An open feed is not activity, so it never keeps the session alive (R52)
    expect(lastActive()).toEqual(before);

    vi.advanceTimersByTime(15_000);
    // Still live: only the "still here" line, which the reader skips. Then the idle timeout passes
    sqlite.exec("UPDATE sessions SET last_active_at = '2000-01-01T00:00:00.000Z'");
    vi.advanceTimersByTime(15_000);

    expect(await feed.next()).toMatchObject({ event: "signed_out" });
  });
});
