// Reads the hosted service's settings from environment variables, which the host fills from its
// secret settings (KTD13). Nothing secret is ever in a committed file (ops/ONLINE-SETUP.md).
import { isAbsolute } from "node:path";

export interface OnlineConfig {
  /** The host's persistent disk: the service's own database and the live published copy */
  dataDir: string;
  /** The gym PC's public key, one line of base64 from publish-public-key.txt */
  publicKeyText: string;
  /** The folder standing in for the bucket's publish prefix, until the bucket adapter exists */
  publishFolder: string;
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
  return {
    dataDir: absolute("JEYOS_ONLINE_DATA_DIR"),
    publicKeyText,
    publishFolder: absolute("JEYOS_PUBLISH_FOLDER"),
    port,
  };
}
