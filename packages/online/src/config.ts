// Reads the hosted service's settings from environment variables, which the host fills from its
// secret settings (KTD13). Nothing secret is ever in a committed file (ops/ONLINE-SETUP.md).
import { isAbsolute } from "node:path";

import { readBucketSettings } from "@jeyos/shared";
import type { BucketSettings } from "@jeyos/shared";

export interface OnlineConfig {
  /** The host's persistent disk: the service's own database and the live published copy */
  dataDir: string;
  /** The gym PC's public key, one line of base64 from publish-public-key.txt */
  publicKeyText: string;
  /** The bucket, with the host's key that reads only the publish prefix, or null without one */
  bucket: BucketSettings | null;
  /** The folder standing in for the bucket, for trying it out; null when the bucket is set */
  publishFolder: string | null;
  port: number;
}

/** Reads env (process.env when the service starts) and refuses to start on a missing or wrong value. */
export function readOnlineConfig(env: Record<string, string | undefined>): OnlineConfig {
  const absolute = (name: string) => {
    const value = env[name];
    if (value === undefined || !isAbsolute(value)) {
      throw new Error(`${name} must be set to the full path of a folder`);
    }
    return value;
  };
  const publicKeyText = env["JEYOS_PUBLISH_PUBLIC_KEY"]?.trim() ?? "";
  if (publicKeyText === "") {
    throw new Error("JEYOS_PUBLISH_PUBLIC_KEY must be set to the gym PC's publish-public-key.txt");
  }
  // Most hosts say which port to listen on in PORT
  const port = Number(env["PORT"] ?? "8080");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a whole number from 1 to 65535");
  }
  // The bucket when its settings are there; otherwise the stand-in folder must be
  const bucket = readBucketSettings(env);
  return {
    dataDir: absolute("JEYOS_ONLINE_DATA_DIR"),
    publicKeyText,
    bucket,
    publishFolder: bucket === null ? absolute("JEYOS_PUBLISH_FOLDER") : null,
    port,
  };
}
