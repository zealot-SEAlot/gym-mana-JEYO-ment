// The bucket stand-in, the bucket settings, and the S3 request signing in @jeyos/shared (U16),
// tested here with Node's hashing, which shared can't import. The real bucket is checked by hand
// with the steps in ops/BACKUP-RESTORE.md, since no provider is chosen yet.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readBucketSettings, signatureV4, signedS3Request } from "@jeyos/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { folderStore, nodeHashes, s3Store } from "./object-store.ts";
import type { ObjectStore } from "./object-store.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array | null) => (data === null ? null : new TextDecoder().decode(data));

describe("folderStore", () => {
  let root: string;
  let store: ObjectStore;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "jeyos-store-test-"));
    store = folderStore(join(root, "bucket"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps, lists, reads, and deletes objects by key", async () => {
    expect(await store.list("replica/")).toEqual([]);

    await store.put("replica/photos/2-b.jpg", bytes("two"));
    await store.put("replica/photos/1-a.jpg", bytes("one"));
    await store.put("publish/gym.db", bytes("published"));

    expect(await store.list("replica/photos/")).toEqual([
      "replica/photos/1-a.jpg",
      "replica/photos/2-b.jpg",
    ]);
    expect(text(await store.get("replica/photos/1-a.jpg"))).toBe("one");
    expect(await store.get("replica/photos/3-c.jpg")).toBeNull();

    await store.delete("replica/photos/1-a.jpg");
    // Deleting a missing key is fine, as in S3
    await store.delete("replica/photos/1-a.jpg");
    expect(await store.list("")).toEqual(["publish/gym.db", "replica/photos/2-b.jpg"]);
  });

  it("refuses a key that could reach outside the bucket folder", async () => {
    for (const key of ["../server.key", "replica/../../x", "a\\b", "", "replica//x"]) {
      await expect(store.put(key, bytes("x"))).rejects.toThrow("Not a usable object key");
    }
  });
});

describe("readBucketSettings", () => {
  const FULL = {
    JEYOS_BUCKET_ENDPOINT: "https://s3.example.test",
    JEYOS_BUCKET_REGION: "auto",
    JEYOS_BUCKET_NAME: "jeyos-backup",
    JEYOS_BUCKET_KEY_ID: "gym-pc",
    JEYOS_BUCKET_SECRET: "not-a-real-secret",
  };

  it("is null when no bucket is set up, so the gym runs without the cloud backup", () => {
    expect(readBucketSettings({})).toBeNull();
    expect(readBucketSettings({ JEYOS_BUCKET_NAME: "" })).toBeNull();
  });

  it("reads all five settings", () => {
    expect(readBucketSettings(FULL)).toEqual({
      endpoint: "https://s3.example.test",
      region: "auto",
      bucket: "jeyos-backup",
      keyId: "gym-pc",
      secret: "not-a-real-secret",
    });
  });

  it("stops the server when only some are set, naming the missing ones", () => {
    expect(() =>
      readBucketSettings({ ...FULL, JEYOS_BUCKET_SECRET: undefined, JEYOS_BUCKET_REGION: "" }),
    ).toThrow("The bucket settings are missing JEYOS_BUCKET_REGION, JEYOS_BUCKET_SECRET");
  });

  it("refuses an endpoint without HTTPS, or with a path after the host", () => {
    for (const endpoint of ["http://s3.example.test", "https://s3.example.test/jeyos"]) {
      expect(() => readBucketSettings({ ...FULL, JEYOS_BUCKET_ENDPOINT: endpoint })).toThrow(
        "JEYOS_BUCKET_ENDPOINT must be https://",
      );
    }
  });
});

describe("signedS3Request", () => {
  it("builds a path-style address with the query, signed for the given time", () => {
    const request = signedS3Request(
      {
        endpoint: "https://s3.example.test/",
        region: "auto",
        bucket: "jeyos-backup",
        keyId: "gym-pc",
        secret: "not-a-real-secret",
      },
      { method: "GET", key: "", query: [["prefix", "replica/photos/"]] },
      new Date("2026-12-08T01:02:03.456Z"),
      nodeHashes,
    );
    expect(request.url).toBe("https://s3.example.test/jeyos-backup/?prefix=replica%2Fphotos%2F");
    expect(request.headers["x-amz-date"]).toBe("20261208T010203Z");
    expect(request.headers["authorization"]).toMatch(
      /^AWS4-HMAC-SHA256 Credential=gym-pc\/20261208\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });
});

// The examples in AWS's own Signature Version 4 guide for S3, with its published example secret
// (not a working key). Matching all three proves the signing, the escaping, and the query order
describe("signatureV4", () => {
  const AWS_EXAMPLE = {
    region: "us-east-1",
    keyId: "EXAMPLE-KEY-ID",
    secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  };
  const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const signature = (header: string) => /Signature=([0-9a-f]{64})$/.exec(header)?.[1];

  it("signs AWS's GET object example", () => {
    const header = signatureV4(
      {
        method: "GET",
        path: "/test.txt",
        query: [],
        headers: {
          host: "examplebucket.s3.amazonaws.com",
          range: "bytes=0-9",
          "x-amz-content-sha256": EMPTY,
          "x-amz-date": "20130524T000000Z",
        },
      },
      AWS_EXAMPLE,
      nodeHashes,
    );
    expect(header).toContain(
      "Credential=EXAMPLE-KEY-ID/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,",
    );
    expect(signature(header)).toBe(
      "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  it("signs AWS's PUT object example, whose key has a character to escape", () => {
    const header = signatureV4(
      {
        method: "PUT",
        path: "/test%24file.text",
        query: [],
        headers: {
          date: "Fri, 24 May 2013 00:00:00 GMT",
          host: "examplebucket.s3.amazonaws.com",
          "x-amz-content-sha256":
            "44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072",
          "x-amz-date": "20130524T000000Z",
          "x-amz-storage-class": "REDUCED_REDUNDANCY",
        },
      },
      AWS_EXAMPLE,
      nodeHashes,
    );
    expect(signature(header)).toBe(
      "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd",
    );
  });

  it("signs AWS's list objects example, with the query in name order", () => {
    const header = signatureV4(
      {
        method: "GET",
        path: "/",
        query: [
          ["prefix", "J"],
          ["max-keys", "2"],
        ],
        headers: {
          host: "examplebucket.s3.amazonaws.com",
          "x-amz-content-sha256": EMPTY,
          "x-amz-date": "20130524T000000Z",
        },
      },
      AWS_EXAMPLE,
      nodeHashes,
    );
    expect(signature(header)).toBe(
      "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7",
    );
  });
});

describe("s3Store", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const store = s3Store({
    endpoint: "https://s3.example.test/",
    region: "auto",
    bucket: "jeyos-backup",
    keyId: "gym-pc",
    secret: "not-a-real-secret",
  });
  const calls = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      method: init?.method,
      url: url as string,
      signed: String((init?.headers as Record<string, string>)["authorization"]).startsWith(
        "AWS4-HMAC-SHA256 Credential=gym-pc/",
      ),
    }));

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("puts, gets, and deletes with signed path-style requests", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response("photo bytes", { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response("<Error/>", { status: 404 }));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await store.put("replica/photos/7-a b.jpg", bytes("photo bytes"));
    expect(text(await store.get("replica/photos/7-a b.jpg"))).toBe("photo bytes");
    expect(await store.get("replica/photos/8-gone.jpg")).toBeNull();
    await store.delete("replica/photos/7-a b.jpg");

    expect(calls()).toEqual([
      {
        method: "PUT",
        url: "https://s3.example.test/jeyos-backup/replica/photos/7-a%20b.jpg",
        signed: true,
      },
      {
        method: "GET",
        url: "https://s3.example.test/jeyos-backup/replica/photos/7-a%20b.jpg",
        signed: true,
      },
      {
        method: "GET",
        url: "https://s3.example.test/jeyos-backup/replica/photos/8-gone.jpg",
        signed: true,
      },
      {
        method: "DELETE",
        url: "https://s3.example.test/jeyos-backup/replica/photos/7-a%20b.jpg",
        signed: true,
      },
    ]);
  });

  it("lists every page of keys", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        "<ListBucketResult><Contents><Key>replica/photos/2-b.jpg</Key></Contents><NextContinuationToken>next+1</NextContinuationToken></ListBucketResult>",
      ),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        "<ListBucketResult><Contents><Key>replica/photos/1-a&amp;.jpg</Key></Contents></ListBucketResult>",
      ),
    );

    expect(await store.list("replica/photos/")).toEqual([
      "replica/photos/1-a&.jpg",
      "replica/photos/2-b.jpg",
    ]);
    expect(calls().map(({ url }) => url)).toEqual([
      "https://s3.example.test/jeyos-backup/?list-type=2&prefix=replica%2Fphotos%2F",
      "https://s3.example.test/jeyos-backup/?list-type=2&prefix=replica%2Fphotos%2F&continuation-token=next%2B1",
    ]);
  });

  it("fails on a refusal, such as a key without permission", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<Error/>", { status: 403 }));

    await expect(store.delete("replica/gym/0001.ltx")).rejects.toThrow(
      "The bucket refused DELETE replica/gym/0001.ltx: 403",
    );
  });
});
