import { createHash } from "node:crypto";
import type { Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import type { Express } from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readOnlineConfig } from "./config.ts";
import { STYLE_HASH } from "./html.ts";
import { openOnlineDatabase } from "./online-db.ts";
import type { LiveCopy } from "./restore-latest.ts";
import { createOnlineApp } from "./server.ts";
import { buildCopy, OWNER_PASSWORD } from "./test-copy.ts";

// The parts of Express's router this test reads, as the gym PC's guard.ts does
interface Layer {
  route?: { path: string; stack: { method: string }[] };
  handle: unknown;
}

function routesOf(app: Express): string[] {
  const found: string[] = [];
  const walk = (stack: Layer[]) => {
    for (const layer of stack) {
      if (layer.route !== undefined) {
        const methods = new Set(layer.route.stack.map((handler) => handler.method.toUpperCase()));
        found.push(...[...methods].map((method) => `${method} ${layer.route!.path}`));
      } else if (typeof layer.handle === "function" && "stack" in layer.handle) {
        walk(layer.handle.stack as Layer[]);
      }
    }
  };
  walk((app.router as unknown as { stack: Layer[] }).stack);
  return found.sort();
}

const MEMBER = { id: 8, name: "Ana Cruz", password: "ana's long password", code: "9F3A" };

describe("the hosted service (U17)", () => {
  let folder: string;
  let onlineDb: Database.Database;
  let copy: LiveCopy;
  let app: Express;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-online-server-"));
    onlineDb = openOnlineDatabase(join(folder, "online.db"));
    copy = { db: new Database(buildCopy({ logins: [MEMBER] }), { readonly: true }), problem: null };
    app = createOnlineApp(onlineDb, copy);
    server = app.listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    copy.db?.close();
    onlineDb.close();
    rmSync(folder, { recursive: true, force: true });
  });

  // Who each route lets in (KTD6, R43). A new route must be added here on purpose
  const EXPECTED: Record<string, "owner" | "member" | "anyone"> = {
    "GET /": "owner",
    "GET /member": "member",
    "GET /sign-in": "anyone",
    "GET /member/sign-in": "anyone",
    "POST /sign-in": "anyone",
    "POST /member/sign-in": "anyone",
    "POST /sign-out": "anyone",
  };

  it("has no route that changes data: signing in and out are the only POSTs", () => {
    expect(routesOf(app)).toEqual(Object.keys(EXPECTED).sort());
  });

  it("lets each requester open exactly the pages written for them (permission matrix)", async () => {
    const signIn = async (path: string, form: Record<string, string>) => {
      const response = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form),
        redirect: "manual",
      });
      return response.headers.get("Set-Cookie")?.split(";")[0] ?? "";
    };
    const cookies = {
      owner: await signIn("/sign-in", { signInName: "jeyo", password: OWNER_PASSWORD }),
      member: await signIn("/member/sign-in", { memberNumber: "8", password: MEMBER.password }),
      signedOut: "",
    };

    for (const [route, allowed] of Object.entries(EXPECTED)) {
      const [method, path] = route.split(" ") as [string, string];
      if (method !== "GET") {
        continue;
      }
      for (const [requester, cookie] of Object.entries(cookies)) {
        const response = await fetch(`${baseUrl}${path}`, {
          headers: { Cookie: cookie },
          redirect: "manual",
        });
        const letIn = allowed === "anyone" || allowed === requester;
        expect(response.status, `${requester}: ${route}`).toBe(letIn ? 200 : 303);
      }
    }
  });

  it("refuses every attempt to change data, even from the signed-in owner", async () => {
    const signedIn = await fetch(`${baseUrl}/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ signInName: "jeyo", password: OWNER_PASSWORD }),
      redirect: "manual",
    });
    const cookie = signedIn.headers.get("Set-Cookie")?.split(";")[0] ?? "";

    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      for (const path of ["/", "/members/1", "/api/renewals", "/today_totals"]) {
        const response = await fetch(`${baseUrl}${path}`, {
          method,
          headers: { Cookie: cookie, "Content-Type": "application/json" },
          body: "{}",
        });
        expect(response.status, `${method} ${path}`).toBe(404);
      }
    }
    // The copy itself is read-only too
    expect(() => copy.db!.exec("UPDATE today_totals SET cash_centavos = 0")).toThrow(/readonly/);
  });

  it("sends the security headers on every response, allowing no script and only its own style", async () => {
    for (const path of ["/sign-in", "/", "/nowhere"]) {
      const response = await fetch(`${baseUrl}${path}`, { redirect: "manual" });
      const policy = response.headers.get("Content-Security-Policy") ?? "";
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain(`style-src '${STYLE_HASH}'`);
      expect(policy).toContain("frame-ancestors 'none'");
      expect(response.headers.get("Strict-Transport-Security")).toBe("max-age=31536000");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("X-Powered-By")).toBeNull();
    }
    // The page's own style is exactly the one the policy allows, or the browser would drop it
    const style = /<style>([^<]*)<\/style>/.exec(await (await fetch(`${baseUrl}/sign-in`)).text());
    const hash = createHash("sha256")
      .update(style?.[1] ?? "")
      .digest("base64");
    expect(STYLE_HASH).toBe(`sha256-${hash}`);
  });

  it("answers a broken form with 400 and never shows an error's details", async () => {
    const tooBig = await fetch(`${baseUrl}/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `password=${"x".repeat(5000)}`,
    });
    expect(tooBig.status).toBe(413);
    expect(await tooBig.text()).toBe("Bad request");
  });
});

describe("readOnlineConfig", () => {
  const dataDir = join(process.cwd(), "online-data");
  const publishFolder = join(process.cwd(), "bucket");
  const env = {
    JEYOS_ONLINE_DATA_DIR: dataDir,
    JEYOS_PUBLISH_FOLDER: publishFolder,
    JEYOS_PUBLISH_PUBLIC_KEY: " MCowBQYDK2VwAyEA \n",
  };

  it("reads the folders, the gym PC's public key, and the host's port", () => {
    expect(readOnlineConfig({ ...env, PORT: "3000" })).toEqual({
      dataDir,
      bucket: null,
      publishFolder,
      publicKeyText: "MCowBQYDK2VwAyEA",
      port: 3000,
      reminders: null,
    });
    expect(readOnlineConfig(env).port).toBe(8080);
  });

  it("reads the reminders: the stand-in folder, or the email provider over HTTPS (U19)", () => {
    const outbox = join(process.cwd(), "outbox");
    expect(readOnlineConfig({ ...env, JEYOS_REMINDER_FOLDER: outbox }).reminders).toEqual({
      email: null,
      folder: outbox,
      daysBefore: 3,
      everyMinutes: 60,
    });

    const provider = {
      ...env,
      JEYOS_EMAIL_API_URL: "https://email.example.test/send",
      JEYOS_EMAIL_API_KEY: "not-a-real-key",
      JEYOS_EMAIL_FROM: "reminders@example.test",
      JEYOS_REMINDER_DAYS_BEFORE: "5",
      JEYOS_REMINDER_EVERY_MINUTES: "30",
    };
    expect(readOnlineConfig(provider).reminders).toEqual({
      email: {
        url: "https://email.example.test/send",
        key: "not-a-real-key",
        from: "reminders@example.test",
      },
      folder: null,
      daysBefore: 5,
      everyMinutes: 30,
    });

    expect(() => readOnlineConfig({ ...provider, JEYOS_EMAIL_FROM: "" })).toThrow(
      "or none of them",
    );
    expect(() =>
      readOnlineConfig({ ...provider, JEYOS_EMAIL_API_URL: "http://email.example.test" }),
    ).toThrow("https://");
    expect(() => readOnlineConfig({ ...provider, JEYOS_REMINDER_DAYS_BEFORE: "0" })).toThrow(
      "JEYOS_REMINDER_DAYS_BEFORE",
    );
    expect(() => readOnlineConfig({ ...env, JEYOS_REMINDER_FOLDER: "outbox" })).toThrow(
      "JEYOS_REMINDER_FOLDER",
    );
  });

  it("reads the bucket with the host's key instead of the folder when its settings are there", () => {
    const config = readOnlineConfig({
      ...env,
      JEYOS_PUBLISH_FOLDER: undefined,
      JEYOS_BUCKET_ENDPOINT: "https://s3.example.test",
      JEYOS_BUCKET_REGION: "auto",
      JEYOS_BUCKET_NAME: "jeyos-backup",
      JEYOS_BUCKET_KEY_ID: "hosted",
      JEYOS_BUCKET_SECRET: "not-a-real-secret",
    });
    expect(config.publishFolder).toBeNull();
    expect(config.bucket).toMatchObject({ bucket: "jeyos-backup", keyId: "hosted" });
  });

  it("refuses to start on a missing or wrong value", () => {
    expect(() => readOnlineConfig({ ...env, JEYOS_ONLINE_DATA_DIR: "data" })).toThrow(
      "JEYOS_ONLINE_DATA_DIR",
    );
    expect(() => readOnlineConfig({ ...env, JEYOS_PUBLISH_FOLDER: undefined })).toThrow(
      "JEYOS_PUBLISH_FOLDER",
    );
    expect(() => readOnlineConfig({ ...env, JEYOS_PUBLISH_PUBLIC_KEY: " " })).toThrow(
      "JEYOS_PUBLISH_PUBLIC_KEY",
    );
    expect(() => readOnlineConfig({ ...env, PORT: "http" })).toThrow("PORT");
  });

  it("refuses an online database a newer release made", () => {
    const folder = mkdtempSync(join(tmpdir(), "jeyos-online-db-"));
    const file = join(folder, "online.db");
    const newer = new Database(file);
    newer.pragma("user_version = 99");
    newer.close();

    expect(() => openOnlineDatabase(file)).toThrow("newer than this release");
    // Opening it again finds it already up to date
    const fresh = join(folder, "fresh.db");
    openOnlineDatabase(fresh).close();
    const again = openOnlineDatabase(fresh);
    expect(again.pragma("user_version", { simple: true })).toBe(3);
    again.close();
    rmSync(folder, { recursive: true, force: true });
  });
});
