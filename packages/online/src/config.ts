// Reads the hosted service's settings from environment variables, which the host fills from its
// secret settings (KTD13). Nothing secret is ever in a committed file (ops/ONLINE-SETUP.md).
import { isAbsolute } from "node:path";

import { readBucketSettings } from "@jeyos/shared";
import type { BucketSettings } from "@jeyos/shared";

import type { EmailApiSettings } from "./reminders/providers.ts";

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
  /** Expiry reminders (U19), or null when no sender is set, so none are sent */
  reminders: ReminderConfig | null;
}

export interface ReminderConfig {
  /** The email provider, or null when reminders go to the stand-in folder */
  email: EmailApiSettings | null;
  /** The folder each reminder is written to instead of sent; null when the provider is set */
  folder: string | null;
  /** How many days before the last active day the first reminder goes out */
  daysBefore: number;
  everyMinutes: number;
}

// A whole number setting from low to high, or its default when it isn't set
function wholeNumber(
  env: Record<string, string | undefined>,
  name: string,
  low: number,
  high: number,
  fallback: number,
): number {
  const value = Number(env[name] ?? fallback);
  if (!Number.isInteger(value) || value < low || value > high) {
    throw new Error(`${name} must be a whole number from ${String(low)} to ${String(high)}`);
  }
  return value;
}

// The email provider when all three of its settings are there, the folder when it is, or nothing
function readReminderConfig(
  env: Record<string, string | undefined>,
  absolute: (name: string) => string,
): ReminderConfig | null {
  const url = env["JEYOS_EMAIL_API_URL"]?.trim() ?? "";
  const key = env["JEYOS_EMAIL_API_KEY"]?.trim() ?? "";
  const from = env["JEYOS_EMAIL_FROM"]?.trim() ?? "";
  let email: EmailApiSettings | null = null;
  if (url !== "" || key !== "" || from !== "") {
    if (url === "" || key === "" || from === "") {
      throw new Error(
        "Set all of JEYOS_EMAIL_API_URL, JEYOS_EMAIL_API_KEY, and JEYOS_EMAIL_FROM, or none of them",
      );
    }
    // The key travels in the request, so only over HTTPS
    if (!url.startsWith("https://")) {
      throw new Error("JEYOS_EMAIL_API_URL must start with https://");
    }
    email = { url, key, from };
  } else if (env["JEYOS_REMINDER_FOLDER"] === undefined) {
    return null;
  }
  return {
    email,
    folder: email === null ? absolute("JEYOS_REMINDER_FOLDER") : null,
    daysBefore: wholeNumber(env, "JEYOS_REMINDER_DAYS_BEFORE", 1, 30, 3),
    everyMinutes: wholeNumber(env, "JEYOS_REMINDER_EVERY_MINUTES", 1, 24 * 60, 60),
  };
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
  const port = wholeNumber(env, "PORT", 1, 65535, 8080);
  // The bucket when its settings are there; otherwise the stand-in folder must be
  const bucket = readBucketSettings(env);
  return {
    dataDir: absolute("JEYOS_ONLINE_DATA_DIR"),
    publicKeyText,
    bucket,
    publishFolder: bucket === null ? absolute("JEYOS_PUBLISH_FOLDER") : null,
    port,
    reminders: readReminderConfig(env, absolute),
  };
}
