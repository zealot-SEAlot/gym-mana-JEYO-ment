import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openOnlineDatabase } from "./online-db.ts";
import { folderStore, restoreLatest } from "./restore-latest.ts";
import type { LiveCopy } from "./restore-latest.ts";
import { createOnlineApp } from "./server.ts";
import { buildCopy, OWNER_PASSWORD, putCopy, testKeys, wrap } from "./test-copy.ts";
import type { TestLogin } from "./test-copy.ts";

const ANA_CODE = "9F3A00112233445566778899AABBC04E";
const BEN_CODE = "1234567890ABCDEF1234567890ABCDEF";

const ana: TestLogin = {
  id: 8,
  name: "Ana Cruz",
  password: "ana's long password",
  code: ANA_CODE,
  expiresOn: "2026-12-10",
  visits: ["2026-12-05T01:00:00.000Z", "2026-12-07T10:30:00.000Z"],
  coaching: [{ manilaDate: "2026-12-06", name: "Coaching session", quantity: 2 }],
};
const ben: TestLogin = {
  id: 9,
  name: "Ben Reyes",
  password: "ben's long password",
  code: BEN_CODE,
  expiresOn: "2027-01-07",
  visits: ["2026-12-01T02:00:00.000Z"],
  coaching: [{ manilaDate: "2026-12-02", name: "Boxing pads", quantity: 1 }],
};

describe("members online (U18)", () => {
  let folder: string;
  let onlineDb: Database.Database;
  let copy: LiveCopy;
  let keys: ReturnType<typeof testKeys>;
  let server: Server;
  let baseUrl: string;

  // Publishes a copy the way the gym PC does and lets the service pick it up. Each copy gets a
  // newer heartbeat, since the service takes only a newer one (U17)
  let copies = 0;
  async function arrives(logins: TestLogin[]) {
    copies += 1;
    const heartbeatAt = new Date(Date.parse("2026-12-07T08:10:00.000Z") + copies * 60_000);
    putCopy(
      join(folder, "bucket"),
      buildCopy({ heartbeatAt: heartbeatAt.toISOString(), logins }),
      keys.privateKey,
    );
    await restoreLatest(
      folderStore(join(folder, "bucket")),
      keys.publicKey,
      join(folder, "data"),
      copy,
      onlineDb,
    );
  }

  async function start() {
    server = createOnlineApp(onlineDb, copy).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  }

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-online-members-"));
    mkdirSync(join(folder, "data"));
    onlineDb = openOnlineDatabase(join(folder, "online.db"));
    copy = { db: null, problem: null };
    keys = testKeys();
    await arrives([ana, ben]);
    await start();
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    copy.db?.close();
    onlineDb.close();
    rmSync(folder, { recursive: true, force: true });
  });

  function signIn(memberNumber: string, password: string) {
    return fetch(`${baseUrl}/member/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ memberNumber, password }),
      redirect: "manual",
    });
  }

  const cookieFrom = (response: Response) =>
    response.headers.get("Set-Cookie")?.split(";")[0] ?? "";

  const open = (path: string, cookie: string) =>
    fetch(`${baseUrl}${path}`, { headers: { Cookie: cookie }, redirect: "manual" });

  async function signedIn(member: TestLogin): Promise<string> {
    const response = await signIn(String(member.id), member.password);
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/member");
    return cookieFrom(response);
  }

  it("shows a signed-in member their own code, expiry, visits, and coaching sessions", async () => {
    const page = await (await open("/member", await signedIn(ana))).text();

    expect(page).toContain("Ana Cruz");
    expect(page).toContain("Member no. 8");
    // The code as text, and as a QR picture drawn in the page
    expect(page).toContain(`<code>${ANA_CODE}</code>`);
    expect(page).toMatch(/<svg[^>]*aria-label="Your door code as a QR picture"/);
    expect(page).toContain("Your last day is Dec 10, 2026.");
    // Newest visit first, on the gym's clock
    expect(page.indexOf("Dec 7, 2026, 6:30")).toBeLessThan(page.indexOf("Dec 5, 2026, 9:00"));
    expect(page).toContain("Coaching session");
  });

  it("never shows a signed-in member anyone else's code, expiry, visits, or sessions (R43)", async () => {
    const cookie = await signedIn(ana);

    // The member is read from the session only: an address naming Ben changes nothing
    for (const path of ["/member?member=9", "/member?id=9", "/member/9", "/members/9", "/"]) {
      const response = await open(path, cookie);
      const page = response.status === 303 ? "" : await response.text();
      expect(page, path).not.toContain(BEN_CODE);
      expect(page, path).not.toContain("Ben Reyes");
      expect(page, path).not.toContain("Jan 7, 2027");
      expect(page, path).not.toContain("Boxing pads");
    }
    // The owner's view sends a member to their own page
    const home = await open("/", cookie);
    expect(home.headers.get("Location")).toBe("/member");
  });

  it("keeps members and the owner apart: neither opens the other's page", async () => {
    const owner = await fetch(`${baseUrl}/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ signInName: "jeyo", password: OWNER_PASSWORD }),
      redirect: "manual",
    });
    const ownerCookie = cookieFrom(owner);

    const ownerOnMember = await open("/member", ownerCookie);
    expect(ownerOnMember.headers.get("Location")).toBe("/member/sign-in");
    const signedOut = await open("/member", "");
    expect(signedOut.headers.get("Location")).toBe("/member/sign-in");
    // The owner's password with a member number is just a wrong password
    expect((await signIn("8", OWNER_PASSWORD)).status).toBe(401);
  });

  it("refuses a wrong password, a number without a login, and the sixth wrong try in 15 minutes", async () => {
    expect((await signIn("8", "a wrong long password")).status).toBe(401);
    // Member 3 declined the online backup or never set a password: not in member_logins
    const noLogin = await signIn("3", ana.password);
    expect(noLogin.status).toBe(401);
    expect(await noLogin.text()).toContain("Wrong member number or password.");
    expect((await signIn("jeyo", OWNER_PASSWORD)).status).toBe(401);

    for (let n = 0; n < 4; n += 1) {
      expect((await signIn("8", "a wrong long password")).status).toBe(401);
    }
    const limited = await signIn("8", ana.password);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("counts 8, 08, and 008 as one member, so leading zeros give no fresh tries", async () => {
    for (const memberNumber of ["8", "08", "008", "08", "008"]) {
      expect((await signIn(memberNumber, "a wrong long password")).status).toBe(401);
    }

    expect((await signIn("0008", ana.password)).status).toBe(429);
    // Anything that isn't a number shares one count of its own
    for (const memberNumber of ["x", "y", "8a", "-8", "z"]) {
      expect((await signIn(memberNumber, ana.password)).status).toBe(401);
    }
    expect((await signIn("w", ana.password)).status).toBe(429);
  });

  it("keeps the door code out of the service's own database, which holds only the member's number", async () => {
    await signedIn(ana);

    expect(onlineDb.prepare("SELECT member_id FROM sessions").pluck().all()).toEqual([8]);
    onlineDb.pragma("wal_checkpoint(TRUNCATE)");
    const bytes = readFileSync(join(folder, "online.db"));
    expect(bytes.includes(ANA_CODE)).toBe(false);
  });

  it("keeps the session through a new copy, and ends it after a desk reset or a replaced card", async () => {
    const cookie = await signedIn(ana);

    await arrives([ana, ben]);
    expect((await open("/member", cookie)).status).toBe(200);

    // A replaced card: the new code is locked anew, so the member signs in again to see it
    const newCode = "AAAABBBBCCCCDDDDEEEEFFFF00001111";
    await arrives([{ ...ana, code: newCode }, ben]);
    expect((await open("/member", cookie)).headers.get("Location")).toBe("/member/sign-in");
    const again = await signedIn(ana);
    expect(await (await open("/member", again)).text()).toContain(newCode);

    // A desk reset: the old password stops working online after the next copy
    await arrives([{ ...ana, code: newCode, password: "a brand new long password" }, ben]);
    expect((await open("/member", again)).headers.get("Location")).toBe("/member/sign-in");
    expect((await signIn("8", ana.password)).status).toBe(401);
    expect((await signIn("8", "a brand new long password")).status).toBe(303);
  });

  it("asks the member to sign in again after the service restarts, since it forgot the code", async () => {
    const cookie = await signedIn(ana);
    await new Promise((done) => server.close(done));

    await start();

    expect((await open("/member", cookie)).headers.get("Location")).toBe("/member/sign-in");
    expect(onlineDb.prepare("SELECT count(*) FROM sessions").pluck().get()).toBe(0);
  });

  it("refuses a copy whose locked code doesn't open with the member's password", async () => {
    const salt = Buffer.alloc(16, 8);
    await arrives([{ ...ana, wrappedCode: wrap(ANA_CODE, 8, "some other password", salt) }]);

    const response = await signIn("8", ana.password);

    expect(response.status).toBe(409);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  it("shows a name as text, never as markup", async () => {
    await arrives([{ ...ana, name: "<script>alert(1)</script>" }]);

    const page = await (await open("/member", await signedIn(ana))).text();

    expect(page).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(page).not.toContain("<script>");
  });

  it("signs the member out with the page's token, back to the member sign-in", async () => {
    const cookie = await signedIn(ana);
    const csrf = /name="csrf" value="([^"]+)"/.exec(await (await open("/member", cookie)).text());

    const out = await fetch(`${baseUrl}/sign-out`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf: csrf?.[1] ?? "" }),
      redirect: "manual",
    });

    expect(out.headers.get("Location")).toBe("/member/sign-in");
    expect((await open("/member", cookie)).headers.get("Location")).toBe("/member/sign-in");
  });
});
