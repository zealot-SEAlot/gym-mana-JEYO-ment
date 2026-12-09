// Where the gym PC keeps files in the bucket (KTD13): member photos (U16) and the published copy
// for the owner's view from home (U17). Two kinds: a folder on this PC for tests and local
// development, and any S3-compatible bucket for the gym. Litestream uploads the database itself;
// this is only for the files the app uploads.
import { createHash, createHmac } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

import { signedS3Request } from "@jeyos/shared";
import type { BucketSettings, SigningHashes } from "@jeyos/shared";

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

/** A folder standing in for the bucket, for tests and local development. */
export function folderStore(root: string): ObjectStore {
  const path = (key: string) => join(root, ...checkedKey(key).split("/"));
  return {
    async put(key, bytes) {
      await mkdir(dirname(path(key)), { recursive: true });
      // Written next to it and renamed over it, so a reader never sees half a file
      await writeFile(`${path(key)}.partial`, bytes);
      await rename(`${path(key)}.partial`, path(key));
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
        .filter((entry) => entry.isFile() && !entry.name.endsWith(".partial"))
        .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        .filter((key) => key.startsWith(prefix))
        .sort();
    },
    async delete(key) {
      await rm(path(key), { force: true });
    },
  };
}

/** SHA-256 and HMAC from Node, for the shared request signing. */
export const nodeHashes: SigningHashes = {
  sha256Hex: (data) => createHash("sha256").update(data).digest("hex"),
  hmacSha256: (key, data) => createHmac("sha256", key).update(data).digest(),
};

/**
 * An S3-compatible bucket, reached with signed HTTPS requests and no extra package.
 * ponytail: lists 1,000 keys a page and follows the pages; fine for a gym's photos
 */
export function s3Store(settings: BucketSettings): ObjectStore {
  const send = async (
    method: string,
    key: string,
    body?: Uint8Array,
    query?: [string, string][],
  ) => {
    const request = signedS3Request(
      settings,
      {
        method,
        key,
        ...(query === undefined ? {} : { query }),
        ...(body === undefined ? {} : { body }),
      },
      new Date(),
      nodeHashes,
    );
    const response = await fetch(request.url, {
      method,
      headers: request.headers,
      ...(body === undefined ? {} : { body }),
    });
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
        const query: [string, string][] = [
          ["list-type", "2"],
          ["prefix", prefix],
        ];
        if (token !== null) {
          query.push(["continuation-token", token]);
        }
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
