// Requests that wait for staff approval, starting with self-service day passes (R65, R66, KTD21).
// Built in U24. A walk-in who paid by GCash or Maya sends the reference number and a photo of the
// receipt from the door tablet. No payment or pass exists until staff approve the request, which
// sells the pass exactly as the desk does (sellDayPass).
import { approvalRequests, dayPasses, payments } from "@jeyos/domain";
import { REQUEST_MINUTES } from "@jeyos/shared";
import type { Payment, RequestAnswer, WaitingRequest } from "@jeyos/shared";
import Database from "better-sqlite3";
import { and, asc, eq, lte, sql } from "drizzle-orm";

import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { normalEntry } from "../payments/entry-context.ts";
import type { EntryAccount } from "../payments/entry-context.ts";
import { deleteReceiptFile, writeReceiptFile } from "../payments/receipts.ts";
import { dayPassToken, sellDayPass } from "../walkins/daypass.service.ts";

const WAIT_MS = REQUEST_MINUTES * 60_000;

/**
 * Expires every request that has waited 15 minutes (AE18) and returns how many. Every function
 * below calls it first, so a late answer is refused even between index.ts's once-a-minute runs.
 * The row lets go of its photo, and the hourly receipt cleanup deletes the file (receipts.ts).
 */
export function expireRequests(gym: GymDatabase, now: Date): number {
  return gym
    .update(approvalRequests)
    .set({ status: "expired", receiptFileName: null })
    .where(
      and(
        eq(approvalRequests.status, "waiting"),
        lte(approvalRequests.requestedAt, new Date(now.getTime() - WAIT_MS).toISOString()),
      ),
    )
    .run().changes;
}

/**
 * Saves a walk-in's request with its receipt photo and returns its id. Refuses a reference number
 * already on a payment (AE19) or already waiting, ignoring spaces and upper and lower case, so
 * neither reaches the desk. jpeg comes from preparePhoto.
 */
export function requestDayPass(
  gym: GymDatabase,
  photosDir: string,
  deviceId: number,
  payment: Payment,
  jpeg: Buffer,
  now: Date,
): number {
  expireRequests(gym, now);
  const { method, referenceNumber } = payment;
  if (method === "cash" || referenceNumber === null) {
    throw new Error("dayPassRequestSchema lets no cash request through");
  }
  const onFile = gym
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.referenceNumberKey, sql`lower(replace(${referenceNumber}, ' ', ''))`),
        eq(payments.voided, false),
      ),
    )
    .get();
  if (onFile !== undefined) {
    throw new HttpError(409, "reference_on_file");
  }
  const receiptFileName = writeReceiptFile(photosDir, "request", jpeg);
  try {
    return gym
      .insert(approvalRequests)
      .values({
        kind: "day_pass",
        method,
        referenceNumber,
        receiptFileName,
        deviceId,
        requestedAt: now.toISOString(),
      })
      .returning({ id: approvalRequests.id })
      .get().id;
  } catch (error) {
    deleteReceiptFile(photosDir, receiptFileName);
    // approval_requests_waiting_reference
    if (error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new HttpError(409, "reference_waiting");
    }
    throw error;
  }
}

/** What the desk still has to answer, oldest first. */
export function waitingRequests(gym: GymDatabase, now: Date): WaitingRequest[] {
  expireRequests(gym, now);
  return gym
    .select({
      id: approvalRequests.id,
      kind: approvalRequests.kind,
      method: approvalRequests.method,
      referenceNumber: approvalRequests.referenceNumber,
      requestedAt: approvalRequests.requestedAt,
    })
    .from(approvalRequests)
    .where(eq(approvalRequests.status, "waiting"))
    .orderBy(asc(approvalRequests.requestedAt), asc(approvalRequests.id))
    .all()
    .map((row) => ({
      ...row,
      expiresAt: new Date(Date.parse(row.requestedAt) + WAIT_MS).toISOString(),
    }));
}

// A request only while it waits. A second desk's answer, or a late one, is refused here
function waitingRequest(gym: GymDatabase, id: number) {
  const request = gym.select().from(approvalRequests).where(eq(approvalRequests.id, id)).get();
  if (request === undefined) {
    throw new HttpError(404, "request_not_found");
  }
  if (request.status !== "waiting") {
    throw new HttpError(
      409,
      request.status === "expired" ? "request_expired" : "request_already_answered",
    );
  }
  return request;
}

/**
 * Approves a request: the payment under the approving account, its receipt photo, the pass, and
 * the answer, all in one transaction. Two desks approving at once give one payment and one pass,
 * because the second finds the request answered. If the reference reached a payment meanwhile,
 * sellDayPass refuses it (409 "reference_on_file") and the request keeps waiting.
 */
export function approveRequest(gym: GymDatabase, id: number, by: EntryAccount, now: Date): void {
  expireRequests(gym, now);
  gym.transaction(() => {
    const request = waitingRequest(gym, id);
    const sold = sellDayPass(
      gym,
      { method: request.method, referenceNumber: request.referenceNumber },
      normalEntry(by, now),
    );
    // The photo moves to the payment, where the daily report links to it (U23)
    gym
      .update(payments)
      .set({ receiptFileName: request.receiptFileName })
      .where(eq(payments.id, sold.paymentId))
      .run();
    gym
      .update(approvalRequests)
      .set({
        status: "approved",
        receiptFileName: null,
        decidedByAccountId: by.accountId,
        decidedByName: by.displayName,
        decidedAt: now.toISOString(),
        dayPassId: sold.id,
      })
      .where(eq(approvalRequests.id, id))
      .run();
  });
}

/** Rejects a request. No payment or pass is made, and the tablet shows the reason. */
export function rejectRequest(
  gym: GymDatabase,
  id: number,
  by: EntryAccount,
  reason: string,
  now: Date,
): void {
  expireRequests(gym, now);
  gym.transaction(() => {
    waitingRequest(gym, id);
    gym
      .update(approvalRequests)
      .set({
        status: "rejected",
        receiptFileName: null,
        decidedByAccountId: by.accountId,
        decidedByName: by.displayName,
        decidedAt: now.toISOString(),
        rejectionReason: reason,
      })
      .where(eq(approvalRequests.id, id))
      .run();
  });
}

/** A waiting request's receipt photo file name, or null. */
export function requestReceipt(gym: GymDatabase, id: number): string | null {
  return (
    gym
      .select({ name: approvalRequests.receiptFileName })
      .from(approvalRequests)
      .where(eq(approvalRequests.id, id))
      .get()?.name ?? null
  );
}

// Only the tablet that sent the request finds it (R42)
const ownRequest = (id: number, deviceId: number) =>
  and(eq(approvalRequests.id, id), eq(approvalRequests.deviceId, deviceId));

/** The answer to a tablet's own request, or null when it isn't its own. */
export function answerFor(
  gym: GymDatabase,
  id: number,
  deviceId: number,
  now: Date,
): RequestAnswer | null {
  expireRequests(gym, now);
  return (
    gym
      .select({
        status: approvalRequests.status,
        rejectionReason: approvalRequests.rejectionReason,
        validOn: dayPasses.manilaDate,
      })
      .from(approvalRequests)
      .leftJoin(dayPasses, eq(dayPasses.id, approvalRequests.dayPassId))
      .where(ownRequest(id, deviceId))
      .get() ?? null
  );
}

/** The token of the pass a tablet's own approved request made, or null. */
export function passTokenFor(gym: GymDatabase, id: number, deviceId: number): string | null {
  const request = gym
    .select({ dayPassId: approvalRequests.dayPassId })
    .from(approvalRequests)
    .where(ownRequest(id, deviceId))
    .get();
  return request?.dayPassId == null ? null : dayPassToken(gym, request.dayPassId);
}
