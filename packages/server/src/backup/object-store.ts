// Where the gym PC keeps files in the bucket (U16, KTD13): member photos now, and U17's published
// copy later. Two kinds: a folder on this PC for tests, and any S3-compatible bucket for the gym.
// Litestream uploads the database itself; this is only for the files the app uploads.
import { createHash, createHmac } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

/** A bucket, or a stand-in for one. Keys use "/" between parts, like "replica/photos/7-ab.jpg". */
export interface ObjectStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** The object's bytes, or null when there is no such key. */
  get(key: string): Promise<Uint8Array | null>;
  /** Every key that starts with prefix. */
  list(prefix: string): Promise<string[]>;
  /** Deletes the object; deleting a missing key is not an error, as in S3. */
  delete(key: string): Promise<void>;
}

// A key that could climb out of the folder, or one with backslashes, is refused
function checkedKey(key: string): string {
  if (
    key === "" ||
    key.includes("\\") ||
    key.split("/").some((part) => part === ".." || part === "")
  ) {
    throw new Error(`Not a usable object key: ${key}`);
  }
  return key;
}

/** A folder standing in for the bucket, for tests and for trying the photo sync without one. */
export function folderStore(root: string): ObjectStore {
  const path = (key: string) => join(root, ...checkedKey(key).split("/"));
  return {
    async put(key, bytes) {
      await mkdir(dirname(path(key)), { recursive: true });
      await writeFile(path(key), bytes);
    },
    async get(key) {
      try {
        return await readFile(path(key));
      } catch {
        return null;
      }
    },
    async list(prefix) {
      let entries;
      try {
        entries = await readdir(root, { recursive: true, withFileTypes: true });
      } catch {
        return [];
      }
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        .filter((key) => key.startsWith(prefix))
        .sort();
    },
    async delete(key) {
      await rm(path(key), { force: true });
    },
  };
}

/** The bucket settings, read from the data folder's backup.env (ops/BACKUP-RESTORE.md). */
export interface BucketSettings {
  /** Such as https://s3.ap-southeast-1.amazonaws.com, or the provider's S3 address */
  endpoint: string;
  region: string;
  bucket: string;
  keyId: string;
  secret: string;
}

// The names in backup.env, shared with ops/litestream.yml so both services use the same keys
const BUCKET_VARIABLES = {
  endpoint: "JEYOS_BUCKET_ENDPOINT",
  region: "JEYOS_BUCKET_REGION",
  bucket: "JEYOS_BUCKET_NAME",
  keyId: "JEYOS_BUCKET_KEY_ID",
  secret: "JEYOS_BUCKET_SECRET",
} as const;

/**
 * The bucket settings from env, or null when none are set: the cloud backup is an extra (R40),
 * so a PC without it runs as before. Some set but not all is a mistake, so it stops the server.
 */
export function readBucketSettings(env: Record<string, string | undefined>): BucketSettings | null {
  const entries = Object.entries(BUCKET_VARIABLES).map(([field, name]) => [field, env[name]]);
  const missing = Object.entries(BUCKET_VARIABLES)
    .filter(([, name]) => (env[name] ?? "") === "")
    .map(([, name]) => name);
  if (missing.length === entries.length) {
    return null;
  }
  if (missing.length > 0) {
    throw new Error(`backup.env is missing ${missing.join(", ")}`);
  }
  const settings = Object.fromEntries(entries) as BucketSettings;
  // The keys travel in every request's signature, so only over HTTPS
  if (!settings.endpoint.startsWith("https://")) {
    throw new Error("JEYOS_BUCKET_ENDPOINT must start with https://");
  }
  return settings;
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();

// S3 wants every character but A-Z a-z 0-9 - . _ ~ escaped, which encodeURIComponent leaves 5 of
const escape = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * The Authorization header for one request, by AWS Signature Version 4, which every
 * S3-compatible provider accepts. headers must already hold host, x-amz-date, and
 * x-amz-content-sha256; all of them are signed. Exported for the test against AWS's own example.
 */
export function signatureV4(
  request: { method: string; url: URL; headers: Record<string, string> },
  settings: Pick<BucketSettings, "region" | "keyId" | "secret">,
): string {
  const amzDate = request.headers["x-amz-date"]!;
  const day = amzDate.slice(0, 8);
  const names = Object.keys(request.headers)
    .map((name) => name.toLowerCase())
    .sort();
  const lower = Object.fromEntries(
    Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value.trim()]),
  );
  const query = [...request.url.searchParams]
    .map(([name, value]) => `${escape(name)}=${escape(value)}`)
    .sort()
    .join("&");
  const canonical = [
    request.method,
    request.url.pathname,
    query,
    names.map((name) => `${name}:${lower[name]!}\n`).join(""),
    names.join(";"),
    lower["x-amz-content-sha256"]!,
  ].join("\n");
  const scope = `${day}/${settings.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  let key = hmac(`AWS4${settings.secret}`, day);
  for (const part of [settings.region, "s3", "aws4_request"]) {
    key = hmac(key, part);
  }
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${settings.keyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}

/**
 * An S3-compatible bucket, reached with signed HTTPS requests and no extra package. It uses
 * path-style addresses (endpoint/bucket/key), which AWS and the S3-compatible providers accept.
 * ponytail: lists at most 1,000 keys a page and follows the pages; fine for a gym's photos
 */
export function s3Store(settings: BucketSettings): ObjectStore {
  const send = async (method: string, key: string, body?: Uint8Array, query = "") => {
    const url = new URL(
      `${settings.endpoint.replace(/\/$/, "")}/${escape(settings.bucket)}/${key
        .split("/")
        .map(escape)
        .join("/")}${query}`,
    );
    const headers: Record<string, string> = {
      "x-amz-date": new Date()
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, ""),
      "x-amz-content-sha256": sha256(body ?? ""),
    };
    // host is signed too, but fetch sends it itself from the address
    headers["authorization"] = signatureV4(
      { method, url, headers: { ...headers, host: url.host } },
      settings,
    );
    const response = await fetch(url, { method, headers, ...(body === undefined ? {} : { body }) });
    if (!response.ok && !(method === "GET" && response.status === 404)) {
      throw new Error(`The bucket refused ${method} ${key}: ${String(response.status)}`);
    }
    return response;
  };
  return {
    async put(key, bytes) {
      await send("PUT", checkedKey(key), bytes);
    },
    async get(key) {
      const response = await send("GET", checkedKey(key));
      return response.status === 404 ? null : new Uint8Array(await response.arrayBuffer());
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | null = null;
      do {
        const query: string =
          `?list-type=2&prefix=${escape(prefix)}` +
          (token === null ? "" : `&continuation-token=${escape(token)}`);
        const xml = await (await send("GET", "", undefined, query)).text();
        for (const [, key] of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) {
          keys.push(unescapeXml(key!));
        }
        token = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null;
      } while (token !== null);
      return keys.sort();
    },
    async delete(key) {
      await send("DELETE", checkedKey(key));
    },
  };
}

function unescapeXml(text: string): string {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}
