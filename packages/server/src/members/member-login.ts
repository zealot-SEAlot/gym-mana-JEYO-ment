// Member logins on the gym PC (R37, KTD3, KTD5, KTD13, U18). Staff give a member a one-time code
// at the desk, and the member types it with a new password on a gym device at the desk. The gym PC
// keeps the password's hash, which the next publish sends to the hosted service, where the member
// signs in. Members never get a session here: setting a password with a desk code is their only
// route on the gym PC, and their phones never need the gym's certificate authority (KTD3).
// A forgotten password is handled the same way: a new desk code and a new password.
//
// The door code is locked for the published copy with a key worked out from the password with
// scrypt, another method and salt than the sign-in hash (DOOR_CODE_WRAP). The gym PC keeps that
// key, since it never keeps the password, and locks the member's current code with it at every
// publish, so a replaced card's new code reaches the member's page too.
import { createCipheriv, createHmac, randomBytes, scrypt } from "node:crypto";

import { DOOR_CODE_WRAP, memberLogins, oneTimeCodes } from "@jeyos/domain";
import { memberAccessCodeSchema, setMemberPasswordSchema } from "@jeyos/shared";
import { and, eq } from "drizzle-orm";
import express from "express";
import type { Router } from "express";
import type { z } from "zod";

import { allow } from "../auth/guard.ts";
import { newCode, useCode } from "../auth/one-time-codes.ts";
import { hashPassword } from "../auth/passwords.ts";
import { clearTries, secondsToWait, takeTry } from "../auth/rate-limit.ts";
import type { Limit } from "../auth/rate-limit.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { findDetails } from "./members.service.ts";

// Long enough for the member to sit at the desk device and choose a password; short enough that
// a code left on the screen soon stops working (KTD5: every code expires)
export const ACCESS_CODE_MINUTES = 30;

// Wrong desk codes allowed in 15 minutes for one member, as for every code (KTD5), and from one
// device. The device's is higher, since one desk device serves every member, and a member typing
// a 20-letter code makes the odd slip
const PER_MEMBER = { maxTries: 5, windowMs: 15 * 60_000 };
const PER_DEVICE = { maxTries: 10, windowMs: 15 * 60_000 };

/**
 * The key for one member's door code, from their password and salt. 64 bytes: the first 32 lock
 * the code with AES-256-GCM, and the last 32 pick its nonce (wrapDoorCode). The hosted service
 * works out the same 64 from the password the member types there.
 */
export function wrapKeyFrom(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 2 * DOOR_CODE_WRAP.keyBytes, DOOR_CODE_WRAP.scrypt, (error, key) => {
      if (error === null) {
        resolve(key);
      } else {
        reject(error);
      }
    });
  });
}

/**
 * The member's door code locked with their key, as base64 of the nonce, the tag, then the locked
 * code. The member's number is checked along with it, so one member's locked code can't be moved
 * onto another's row. The nonce comes from the code and the key's second half, so the same code
 * locks the same way at every publish and the copy changes only when the code or the password
 * does: the hosted service sees that and asks the member to sign in again for the new code. Two
 * different codes never share a nonce under one key, which is what AES-GCM needs.
 */
export function wrapDoorCode(code: string, memberId: number, wrapKey: Buffer): string {
  const nonce = createHmac("sha256", wrapKey.subarray(DOOR_CODE_WRAP.keyBytes))
    .update(code)
    .digest()
    .subarray(0, DOOR_CODE_WRAP.nonceBytes);
  const cipher = createCipheriv("aes-256-gcm", wrapKey.subarray(0, DOOR_CODE_WRAP.keyBytes), nonce);
  cipher.setAAD(Buffer.from(String(memberId)));
  const locked = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), locked]).toString("base64");
}

/**
 * A new access code for the member, replacing any earlier one. Only for a member who keeps the
 * online backup: the online login runs from the online copy, which a member who declined it isn't
 * in with a password (R8, KTD13).
 */
export function issueAccessCode(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  memberId: number,
  now: Date,
): { code: string; expiresAt: string } | "member_not_found" | "no_online_backup" {
  return gym.transaction(() => {
    const member = findDetails(gym, localOnly, memberId);
    if (member === null) {
      return "member_not_found";
    }
    if (!member.onlineBackup) {
      return "no_online_backup";
    }
    const { code, codeHash } = newCode();
    const expiresAt = new Date(now.getTime() + ACCESS_CODE_MINUTES * 60_000).toISOString();
    // The one_time_codes_one_per_member index allows one, so the old one goes first
    gym
      .delete(oneTimeCodes)
      .where(and(eq(oneTimeCodes.purpose, "member_access"), eq(oneTimeCodes.memberId, memberId)))
      .run();
    gym
      .insert(oneTimeCodes)
      .values({
        purpose: "member_access",
        codeHash,
        memberId,
        createdAt: now.toISOString(),
        expiresAt,
      })
      .run();
    return { code, expiresAt };
  });
}

/** Mounted at /api/member-login: POST /codes for the desk, and POST /password for the member. */
export function memberLoginRouter(gym: GymDatabase, localOnly: LocalOnlyDatabase): Router {
  const router = express.Router();

  router.post(
    "/codes",
    allow("owner", "staff"),
    validateBody(memberAccessCodeSchema),
    (request, response) => {
      const { memberId } = request.body as z.infer<typeof memberAccessCodeSchema>;
      const result = issueAccessCode(gym, localOnly, memberId, new Date());
      if (result === "member_not_found") {
        throw new HttpError(404, result);
      }
      if (result === "no_online_backup") {
        throw new HttpError(409, result);
      }
      // The only time the code is ever shown
      response.status(201).json(result);
    },
  );

  // Anyone, since members have no session here; the desk code is what proves staff let them in,
  // like the door tablet's pairing code. A right code works once (useCode)
  router.post(
    "/password",
    allow("anyone"),
    validateBody(setMemberPasswordSchema),
    async (request, response) => {
      const { memberId, code, password } = request.body as z.infer<typeof setMemberPasswordSchema>;
      // The main defence is the code itself: 20 letters from 29, about 97 bits, which nobody
      // guesses. The limits only slow a pest down. Wrong codes count for this member and for the
      // device sending them, since the caller picks the member number. There is no gym-wide
      // limit: anyone could fill it and lock every member out. The address is the connection's
      // own, never a forwarded header (KTD5)
      const now = new Date();
      const memberKey = `code:member-access:${String(memberId)}`;
      const limits: [string, Limit][] = [
        [memberKey, PER_MEMBER],
        [`code:member-access:ip:${request.socket.remoteAddress ?? "unknown"}`, PER_DEVICE],
      ];
      for (const [key, limit] of limits) {
        const waitSeconds = secondsToWait(gym, key, now, limit);
        if (waitSeconds > 0) {
          response.set("Retry-After", String(waitSeconds));
          throw new HttpError(429, "too_many_tries");
        }
      }

      // The code is checked and used up first, with a quick SHA-256 lookup, so a wrong code
      // never costs the slow password hash or scrypt. Nothing waits between the check above and
      // counting a wrong code below, so guesses sent at once can't slip past the limits. A right
      // code is spent even if saving below fails; the member then just gets a new desk code
      const result = gym.transaction((tx) => {
        const used = useCode(tx, "member_access", code, now, memberId);
        // Asked again: the member may have withdrawn the online backup since the code was given
        if (used === "used" && findDetails(gym, localOnly, memberId)?.onlineBackup !== true) {
          throw new HttpError(409, "no_online_backup");
        }
        return used;
      });
      if (result !== "used") {
        for (const [key, limit] of limits) {
          takeTry(gym, key, now, limit);
        }
        throw new HttpError(401, result === "wrong" ? "wrong_member_code" : "member_code_expired");
      }
      // Only the member's own count: the device's runs out with its window, so one right code
      // can't hand a guessing device fresh tries
      clearTries(gym, memberKey);

      const hashed = await hashPassword(password);
      const wrapSalt = randomBytes(DOOR_CODE_WRAP.saltBytes);
      const wrapKey = await wrapKeyFrom(password, wrapSalt);
      const login = {
        ...hashed,
        wrapSalt: wrapSalt.toString("base64"),
        wrapKey: wrapKey.toString("base64"),
        setAt: now.toISOString(),
      };
      gym
        .insert(memberLogins)
        .values({ memberId, ...login })
        .onConflictDoUpdate({ target: memberLogins.memberId, set: login })
        .run();
      response.status(204).end();
    },
  );

  return router;
}
