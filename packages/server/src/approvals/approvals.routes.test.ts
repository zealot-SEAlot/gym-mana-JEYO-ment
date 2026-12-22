// Self-service day passes through real HTTP: a paired door tablet asks, and Lee answers at the desk.
// Who may call each route is the permission matrix's job (permission-matrix.test.ts)
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { devices } from "@jeyos/domain";
import { manilaDate } from "@jeyos/shared";
import type { WaitingRequest } from "@jeyos/shared";
import type Database from "better-sqlite3";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.ts";
import { hashToken, randomToken, startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { deleteExpiredReceipts, receiptsFolder } from "../payments/receipts.ts";
import { expireRequests } from "./approvals.service.ts";

type Headers = Record<string, string>;

describe("approval routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  let photosDir: string;
  let staff: Headers;
  let door: Headers;
  let picture: Buffer;

  beforeEach(async () => {
    photosDir = mkdtempSync(join(tmpdir(), "jeyos-approvals-test-"));
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: opened.localOnlyDb,
      photosDir,
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}/api`;
    const session = startSession(gym, 2, new Date());
    staff = { Cookie: `__Host-jeyos-session=${session.token}`, "X-CSRF-Token": session.csrfToken };
    door = pairTablet();
    picture = await sharp({
      create: { width: 30, height: 60, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
  });

  afterEach(async () => {
    vi.useRealTimers();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    sqlite.close();
    rmSync(photosDir, { recursive: true, force: true });
  });

  function pairTablet(): Headers {
    const token = randomToken();
    const csrfToken = randomToken();
    gym
      .insert(devices)
      .values({ tokenHash: hashToken(token), csrfToken, pairedAt: new Date().toISOString() })
      .run();
    return { Cookie: `__Host-jeyos-device=${token}`, "X-CSRF-Token": csrfToken };
  }

  /** The form the tablet sends: how they paid, and the receipt photo. */
  function ask(referenceNumber: string, { method = "gcash", photo = picture, as = door } = {}) {
    const form = new FormData();
    form.set("method", method);
    form.set("referenceNumber", referenceNumber);
    form.set("photo", new Blob([new Uint8Array(photo)]), "receipt.jpg");
    return fetch(`${baseUrl}/approvals/day-passes`, { method: "POST", headers: as, body: form });
  }
  const askedId = async (referenceNumber = "1023 456") =>
    ((await (await ask(referenceNumber)).json()) as { id: number }).id;
  const get = (path: string, as: Headers) => fetch(baseUrl + path, { headers: as });
  const post = (path: string, body?: unknown) =>
    fetch(baseUrl + path, {
      method: "POST",
      headers: { ...staff, "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  const answer = async (id: number) =>
    (await get(`/approvals/day-passes/${String(id)}`, door)).json();
  const waiting = async () => (await get("/approvals", staff)).json() as Promise<WaitingRequest[]>;
  const count = (table: string) =>
    (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

  it("AE17: approving records one payment under Lee with the receipt, and the pass scans in", async () => {
    expect(await (await get("/approvals/day-passes/price", door)).json()).toEqual({
      priceCentavos: 8000,
    });
    const id = await askedId();
    expect(await answer(id)).toEqual({ status: "waiting", rejectionReason: null, validOn: null });
    expect(await waiting()).toMatchObject([{ id, method: "gcash", referenceNumber: "1023 456" }]);
    const receipt = await get(`/approvals/${String(id)}/receipt`, staff);
    expect(receipt.headers.get("Content-Type")).toBe("image/jpeg");
    // Nothing is sold yet
    expect([count("payments"), count("day_passes")]).toEqual([0, 0]);

    expect((await post(`/approvals/${String(id)}/approve`)).status).toBe(204);

    const today = manilaDate(new Date());
    expect(await answer(id)).toEqual({ status: "approved", rejectionReason: null, validOn: today });
    expect(await waiting()).toEqual([]);
    expect(
      sqlite
        .prepare(
          "SELECT id, method, reference_number, amount_centavos, entered_by_name FROM payments",
        )
        .all(),
    ).toEqual([
      {
        id: 1,
        method: "gcash",
        reference_number: "1023 456",
        amount_centavos: 8000,
        entered_by_name: "Lee",
      },
    ]);
    // The photo is now the payment's
    expect((await get("/payments/1/receipt", staff)).status).toBe(200);
    const qr = await get(`/approvals/day-passes/${String(id)}/qr.svg`, door);
    expect(qr.headers.get("Content-Type")).toMatch(/^image\/svg/);

    const { token } = sqlite.prepare("SELECT token FROM day_passes").get() as { token: string };
    const scan = await fetch(`${baseUrl}/check-ins/scan`, {
      method: "POST",
      headers: { ...door, "Content-Type": "application/json" },
      body: JSON.stringify({ scannedValue: token }),
    });
    expect(await scan.json()).toMatchObject({ accepted: true });
  });

  it("two desks approving at the same moment give one payment and one pass", async () => {
    const id = await askedId();

    const answers = await Promise.all([
      post(`/approvals/${String(id)}/approve`),
      post(`/approvals/${String(id)}/approve`),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect([count("payments"), count("day_passes")]).toEqual([1, 1]);
  });

  it("a rejection sells nothing, tells the tablet why, and lets the reference be sent again", async () => {
    const id = await askedId();
    expect((await post(`/approvals/${String(id)}/reject`, { reason: " " })).status).toBe(400);

    const reason = "The payment hasn't arrived";
    expect((await post(`/approvals/${String(id)}/reject`, { reason })).status).toBe(204);

    expect(await answer(id)).toEqual({
      status: "rejected",
      rejectionReason: reason,
      validOn: null,
    });
    expect(count("payments")).toBe(0);
    expect((await get(`/approvals/day-passes/${String(id)}/qr.svg`, door)).status).toBe(404);
    const late = await post(`/approvals/${String(id)}/approve`);
    expect([late.status, await late.json()]).toEqual([409, { error: "request_already_answered" }]);
    expect((await ask("1023 456")).status).toBe(201);
  });

  it("AE18: a request nobody answers expires after 15 minutes and can't be approved", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    const id = await askedId();

    vi.setSystemTime(start + 14 * 60_000);
    expect(expireRequests(gym, new Date())).toBe(0);
    vi.setSystemTime(start + 15 * 60_000 + 1000);

    const late = await post(`/approvals/${String(id)}/approve`);
    expect([late.status, await late.json()]).toEqual([409, { error: "request_expired" }]);
    expect(await answer(id)).toMatchObject({ status: "expired" });
    expect(await waiting()).toEqual([]);
    expect(count("payments")).toBe(0);
  });

  it("AE19: refuses a reference already on a payment or already waiting, ignoring spaces and case", async () => {
    await post("/day-passes", { method: "gcash", referenceNumber: "PAID 1" });
    const onFile = await ask("paid1");
    expect([onFile.status, await onFile.json()]).toEqual([409, { error: "reference_on_file" }]);

    await ask("AB 12");
    const twice = await ask("ab12");
    expect([twice.status, await twice.json()]).toEqual([409, { error: "reference_waiting" }]);
    // The refused request left no photo behind
    expect(readdirSync(receiptsFolder(photosDir))).toHaveLength(1);
    expect(await waiting()).toHaveLength(1);
  });

  it("keeps the request waiting when its reference reached a payment before the desk answered", async () => {
    const id = await askedId("AB 12");
    await post("/day-passes", { method: "gcash", referenceNumber: "AB12" });

    const refused = await post(`/approvals/${String(id)}/approve`);

    expect([refused.status, await refused.json()]).toEqual([409, { error: "reference_on_file" }]);
    expect(await waiting()).toHaveLength(1);
    expect(count("day_passes")).toBe(1);
  });

  it("refuses cash, a missing reference, a file that isn't a photo, and a body that isn't a form", async () => {
    expect((await ask("1", { method: "cash" })).status).toBe(400);
    const blank = await ask(" ");
    expect(await blank.json()).toMatchObject({ details: { fields: { referenceNumber: [{}] } } });
    expect((await ask("1", { photo: Buffer.from("MZ not a photo") })).status).toBe(415);
    const notForm = await fetch(`${baseUrl}/approvals/day-passes`, {
      method: "POST",
      headers: { ...door, "Content-Type": "application/json" },
      body: "{}",
    });
    expect(notForm.status).toBe(400);
    expect(count("approval_requests")).toBe(0);
  });

  it("a tablet can't read another tablet's request or pass", async () => {
    const id = await askedId();
    await post(`/approvals/${String(id)}/approve`);
    const other = pairTablet();

    expect((await get(`/approvals/day-passes/${String(id)}`, other)).status).toBe(404);
    expect((await get(`/approvals/day-passes/${String(id)}/qr.svg`, other)).status).toBe(404);
    expect((await get("/approvals/day-passes/abc", door)).status).toBe(404);
  });

  it("limits each tablet to 20 requests in 15 minutes", async () => {
    for (let sent = 0; sent < 20; sent++) {
      expect((await ask(" ")).status).toBe(400);
    }

    const response = await ask("1");
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("the hourly cleanup keeps a waiting request's photo, and deletes it once rejected", async () => {
    const id = await askedId();
    expect(deleteExpiredReceipts(gym, photosDir, new Date())).toBe(0);

    await post(`/approvals/${String(id)}/reject`, { reason: "No payment" });

    expect(deleteExpiredReceipts(gym, photosDir, new Date())).toBe(1);
    expect(existsSync(receiptsFolder(photosDir))).toBe(true);
    expect((await get(`/approvals/${String(id)}/receipt`, staff)).status).toBe(404);
  });

  it("the desk feed sends the waiting list on connecting, and again when it changes", async () => {
    const early = await askedId("1");
    const feed = await get("/desk-feed", staff);
    const reader = feed.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    const nextList = async () => {
      while (!buffer.includes("\n\n")) {
        buffer += (await reader.read()).value ?? "";
      }
      const end = buffer.indexOf("\n\n");
      const [event, data] = buffer.slice(0, end).split("\n");
      buffer = buffer.slice(end + 2);
      expect(event).toBe("event: approvals");
      return (JSON.parse(data!.slice("data: ".length)) as WaitingRequest[]).map(({ id }) => id);
    };

    // The request sent before the desk connected isn't missed
    expect(await nextList()).toEqual([early]);
    const second = await askedId("2");
    expect(await nextList()).toEqual([early, second]);
    await post(`/approvals/${String(early)}/approve`);
    expect(await nextList()).toEqual([second]);
    await reader.cancel();
  });
});
