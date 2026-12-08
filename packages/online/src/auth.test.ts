import type { Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import bcrypt from "bcryptjs";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { verifyPassword } from "./auth.ts";
import { openOnlineDatabase } from "./online-db.ts";
import { folderStore, restoreLatest } from "./restore-latest.ts";
import type { LiveCopy } from "./restore-latest.ts";
import { createOnlineApp } from "./server.ts";
import { buildCopy, OWNER_PASSWORD, putCopy, testKeys } from "./test-copy.ts";
import type { TestCopy } from "./test-copy.ts";

describe("the owner's online sign-in (U17 step 4)", () => {
  let folder: string;
  let onlineDb: Database.Database;
  let copy: LiveCopy;
  let keys: ReturnType<typeof testKeys>;
  let server: Server;
  let baseUrl: string;

  // Publishes a copy the way the gym PC does and lets the service pick it up
  async function arrives(values: TestCopy = {}) {
    putCopy(join(folder, "bucket"), buildCopy(values), keys.privateKey);
    await restoreLatest(
      folderStore(join(folder, "bucket")),
      keys.publicKey,
      join(folder, "data"),
      copy,
      onlineDb,
    );
  }

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-online-auth-"));
    mkdirSync(join(folder, "data"));
    onlineDb = openOnlineDatabase(join(folder, "online.db"));
    copy = { db: null, problem: null };
    keys = testKeys();
    await arrives();
    server = createOnlineApp(onlineDb, copy).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.useRealTimers();
    await new Promise((done) => server.close(done));
    copy.db?.close();
    onlineDb.close();
    rmSync(folder, { recursive: true, force: true });
  });

  function signIn(signInName: string, password: string) {
    return fetch(`${baseUrl}/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ signInName, password }),
      redirect: "manual",
    });
  }

  const cookieFrom = (response: Response) =>
    response.headers.get("Set-Cookie")?.split(";")[0] ?? "";

  const home = (cookie: string) =>
    fetch(`${baseUrl}/`, { headers: { Cookie: cookie }, redirect: "manual" });

  it("signs the owner in with the gym password, and the view opens", async () => {
    const response = await signIn("Jeyo", OWNER_PASSWORD);

    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/");
    const setCookie = response.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toMatch(/^__Host-jeyos-online=/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    const page = await home(cookieFrom(response));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("last updated");
  });

  it("refuses a staff account, a wrong password, and a signed-out visit", async () => {
    // Staff accounts are never in the published copy (KTD13)
    expect((await signIn("lee", OWNER_PASSWORD)).status).toBe(401);
    expect((await signIn("jeyo", "wrong password here")).status).toBe(401);

    const signedOut = await home("");
    expect(signedOut.status).toBe(303);
    expect(signedOut.headers.get("Location")).toBe("/sign-in");
    const form = await fetch(`${baseUrl}/sign-in`);
    expect(await form.text()).toContain('<form method="post" action="/sign-in">');
  });

  it("refuses the sixth wrong password within 15 minutes, even the right one, until the window ends", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T08:00:00.000Z"));
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect((await signIn("jeyo", "wrong password here")).status).toBe(401);
    }

    const sixth = await signIn("jeyo", OWNER_PASSWORD);
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get("Retry-After"))).toBe(900);

    vi.setSystemTime(new Date("2026-12-07T08:15:01.000Z"));
    expect((await signIn("jeyo", OWNER_PASSWORD)).status).toBe(303);
  });

  it("ends the owner's sessions when a new copy has another password hash", async () => {
    const cookie = cookieFrom(await signIn("jeyo", OWNER_PASSWORD));
    expect((await home(cookie)).status).toBe(200);

    // The owner changed the password at the gym, and the next copy carries the new hash
    await arrives({
      heartbeatAt: "2026-12-07T10:05:00.000Z",
      ownerHash: bcrypt.hashSync("a brand new password", 4),
    });
    expect(copy.problem).toBeNull();

    expect((await home(cookie)).status).toBe(303);
    expect(onlineDb.prepare("SELECT count(*) FROM sessions").pluck().get()).toBe(0);
  });

  it("ends a session left idle past the owner's timeout (R52)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T08:00:00.000Z"));
    const cookie = cookieFrom(await signIn("jeyo", OWNER_PASSWORD));

    vi.setSystemTime(new Date("2026-12-07T08:29:00.000Z"));
    expect((await home(cookie)).status).toBe(200);
    // 30 minutes after the last visit, not after sign-in
    vi.setSystemTime(new Date("2026-12-07T08:59:30.000Z"));
    expect((await home(cookie)).status).toBe(303);
  });

  it("signs out only with the page's CSRF token", async () => {
    const cookie = cookieFrom(await signIn("jeyo", OWNER_PASSWORD));
    const csrf = /name="csrf" value="([^"]+)"/.exec(await (await home(cookie)).text())?.[1] ?? "";
    const signOut = (token: string) =>
      fetch(`${baseUrl}/sign-out`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrf: token }),
        redirect: "manual",
      });

    expect((await signOut("forged")).status).toBe(403);
    expect((await home(cookie)).status).toBe(200);

    expect((await signOut(csrf)).status).toBe(303);
    expect((await home(cookie)).status).toBe(303);
  });

  it("can't sign in before the first copy arrives", async () => {
    copy.db?.close();
    copy.db = null;

    expect((await signIn("jeyo", OWNER_PASSWORD)).status).toBe(503);
  });

  it("checks a bcrypt hash and an argon2id hash, as the gym PC makes either (KTD5)", async () => {
    expect(await verifyPassword("pw", bcrypt.hashSync("pw", 4), "bcrypt")).toBe(true);
    const argon2 = await import("argon2");
    const hash = await argon2.hash("pw", { type: argon2.argon2id });
    expect(await verifyPassword("pw", hash, "argon2id")).toBe(true);
    expect(await verifyPassword("other", hash, "argon2id")).toBe(false);
  });
});
