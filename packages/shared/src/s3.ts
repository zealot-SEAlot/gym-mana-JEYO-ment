// Signed requests to an S3-compatible bucket (KTD13): the gym PC uploads the backup photos and the
// published copy (U16, U17), and the hosted service downloads the published copy. Every provider
// that speaks S3 accepts AWS Signature Version 4, which needs only SHA-256 and HMAC.
//
// shared gets no Node or browser globals, so each caller passes in its own hashing (node:crypto on
// both the gym PC and the host) and sends the request with its own fetch.

/** One bucket and one key for it. Which key decides what the requests may do (KTD13). */
export interface BucketSettings {
  /** The provider's S3 address with no path, such as https://s3.ap-southeast-1.amazonaws.com */
  endpoint: string;
  region: string;
  bucket: string;
  keyId: string;
  secret: string;
}

/** The two hashes the signature needs, from the caller's crypto library. */
export interface SigningHashes {
  sha256Hex(data: string | Uint8Array): string;
  hmacSha256(key: string | Uint8Array, data: string): Uint8Array;
}

// The names the gym PC's backup.env and the host's secret settings use
const BUCKET_VARIABLES = {
  endpoint: "JEYOS_BUCKET_ENDPOINT",
  region: "JEYOS_BUCKET_REGION",
  bucket: "JEYOS_BUCKET_NAME",
  keyId: "JEYOS_BUCKET_KEY_ID",
  secret: "JEYOS_BUCKET_SECRET",
} as const;

/**
 * The bucket settings from env, or null when none are set: the online extras are optional (R40),
 * so a PC or host without them runs as before. Some set but not all is a mistake, so it throws.
 */
export function readBucketSettings(env: Record<string, string | undefined>): BucketSettings | null {
  const names = Object.values(BUCKET_VARIABLES);
  const missing = names.filter((name) => (env[name] ?? "") === "");
  if (missing.length === names.length) {
    return null;
  }
  if (missing.length > 0) {
    throw new Error(`The bucket settings are missing ${missing.join(", ")}`);
  }
  const settings = Object.fromEntries(
    Object.entries(BUCKET_VARIABLES).map(([field, name]) => [field, env[name]]),
  ) as unknown as BucketSettings;
  // The key signs every request, so only over HTTPS, and to a host with no path after it
  if (!/^https:\/\/[^/]+\/?$/.test(settings.endpoint)) {
    throw new Error("JEYOS_BUCKET_ENDPOINT must be https:// and the provider's host, with no path");
  }
  return settings;
}

/** Escapes like S3 wants: every character but A-Z a-z 0-9 - . _ ~ */
export function escapeS3(text: string): string {
  return encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * The Authorization header for one request. path is already escaped; query holds unescaped
 * names and values. headers must hold host, x-amz-date, and x-amz-content-sha256, and all of
 * them are signed.
 */
export function signatureV4(
  request: {
    method: string;
    path: string;
    query: [string, string][];
    headers: Record<string, string>;
  },
  settings: Pick<BucketSettings, "region" | "keyId" | "secret">,
  hashes: SigningHashes,
): string {
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value.trim()]),
  );
  const names = Object.keys(headers).sort();
  const amzDate = headers["x-amz-date"]!;
  const day = amzDate.slice(0, 8);
  const canonical = [
    request.method,
    request.path,
    request.query
      .map(([name, value]) => `${escapeS3(name)}=${escapeS3(value)}`)
      .sort()
      .join("&"),
    names.map((name) => `${name}:${headers[name]!}\n`).join(""),
    names.join(";"),
    headers["x-amz-content-sha256"]!,
  ].join("\n");
  const scope = `${day}/${settings.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, hashes.sha256Hex(canonical)].join("\n");
  let key = hashes.hmacSha256(`AWS4${settings.secret}`, day);
  for (const part of [settings.region, "s3", "aws4_request"]) {
    key = hashes.hmacSha256(key, part);
  }
  const signature = hex(hashes.hmacSha256(key, toSign));
  return `AWS4-HMAC-SHA256 Credential=${settings.keyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}

/**
 * The address and headers for one request to the bucket, signed for now. It uses path-style
 * addresses (endpoint/bucket/key), which AWS and the S3-compatible providers accept. The caller
 * sends it with fetch; fetch adds the host header itself, so it isn't returned.
 */
export function signedS3Request(
  settings: BucketSettings,
  request: { method: string; key: string; query?: [string, string][]; body?: Uint8Array },
  now: Date,
  hashes: SigningHashes,
): { url: string; headers: Record<string, string> } {
  const endpoint = settings.endpoint.replace(/\/$/, "");
  const host = endpoint.slice("https://".length);
  const path = `/${escapeS3(settings.bucket)}/${request.key.split("/").map(escapeS3).join("/")}`;
  const query = request.query ?? [];
  const headers: Record<string, string> = {
    "x-amz-date": now
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, ""),
    "x-amz-content-sha256": hashes.sha256Hex(request.body ?? ""),
  };
  headers["authorization"] = signatureV4(
    { method: request.method, path, query, headers: { ...headers, host } },
    settings,
    hashes,
  );
  const search = query.map(([name, value]) => `${escapeS3(name)}=${escapeS3(value)}`).join("&");
  return { url: `${endpoint}${path}${search === "" ? "" : `?${search}`}`, headers };
}
