// The live desk feed (R14, KTD10, U5b), mounted at /api/desk-feed. Every door scan reaches the desk
// screen through Server-Sent Events: one long GET the browser keeps open and reopens by itself.
// Each event's ID is its door-event ID, so a desk that reconnects says the last one it saw and
// gets exactly the ones after it, in order. Only owner and staff sessions may listen, and the
// stream closes as soon as that session ends.
// The same stream carries an "approvals" event (R66, U24): the whole list of requests still waiting,
// sent when a desk connects and whenever the list changes. A desk that reconnects gets the current
// list, so it can't miss a request. It has no ID, so it never moves the door-event numbering.
import { checkIns, doorEvents, rejections } from "@jeyos/domain";
import { manilaDate } from "@jeyos/shared";
import type { DoorEvent } from "@jeyos/shared";
import { and, eq, gt, max } from "drizzle-orm";
import express from "express";
import type { Router } from "express";

import { waitingRequests } from "../approvals/approvals.service.ts";
import { allow } from "../auth/guard.ts";
import { stillSignedIn } from "../auth/sign-in.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { findMember } from "../members/members.service.ts";

// How often an open feed checks that its session is still live when no scans arrive, so an idle
// timeout pauses the desk within this long (KTD10). The comment line it sends also keeps the
// connection from looking dead to the browser
const SESSION_CHECK_MS = 15_000;

// Every open feed on this server, each waiting to hear that a scan or a request changed
const listeners = new Set<() => void>();

/** Called after a scan is saved or a request is sent or answered, so every open feed sends it. */
export function notifyDeskFeeds(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * The day's door events after the given door-event ID, oldest first: accepted door check-ins and
 * stored rejections merged into one list by their shared numbering.
 */
export function doorEventsAfter(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  afterId: number,
  day: string,
): DoorEvent[] {
  const accepted = gym
    .select({
      id: checkIns.doorEventId,
      at: checkIns.occurredAt,
      memberId: checkIns.memberId,
      dayPassId: checkIns.dayPassId,
    })
    .from(checkIns)
    .where(and(gt(checkIns.doorEventId, afterId), eq(checkIns.manilaDate, day)))
    .all();
  const refused = gym
    .select()
    .from(rejections)
    .where(and(gt(rejections.doorEventId, afterId), eq(rejections.manilaDate, day)))
    .all();
  // Rejections someone already let in, so the desk shows no second "Check in anyway"
  const overridden = new Set(
    gym
      .select({ id: checkIns.overriddenRejectionId })
      .from(checkIns)
      .where(and(eq(checkIns.manilaDate, day), eq(checkIns.voided, false)))
      .all()
      .map((row) => row.id),
  );

  const who = (memberId: number | null) => {
    const member = memberId === null ? null : findMember(gym, localOnly, memberId);
    return { memberId, name: member?.name ?? null, hasPhoto: member?.hasPhoto ?? false };
  };
  return [
    ...accepted.map((row) => ({
      // Door check-ins always have a door event (check_ins_door_or_desk); gt() left out the rest
      id: row.id!,
      at: row.at,
      accepted: true,
      reason: null,
      ...who(row.memberId),
      dayPass: row.dayPassId !== null,
      scannedValue: null,
      rejectionId: null,
      overridden: false,
    })),
    ...refused.map((row) => ({
      id: row.doorEventId,
      at: row.occurredAt,
      accepted: false,
      reason: row.reason,
      ...who(row.memberId),
      dayPass: row.dayPassId !== null,
      scannedValue: row.scannedValue,
      rejectionId: row.id,
      overridden: overridden.has(row.id),
    })),
  ].sort((a, b) => a.id - b.id);
}

/** GET / is the live stream; GET /today is the day so far, for the desk to load first. */
export function deskFeedRouter(gym: GymDatabase, localOnly: LocalOnlyDatabase): Router {
  const router = express.Router();

  // Opening the screen loads today's scans over the normal API, which is also how a desk catches
  // up after the server restarts (KTD10)
  router.get("/today", allow("owner", "staff"), (_request, response) => {
    response.json(doorEventsAfter(gym, localOnly, 0, manilaDate(new Date())));
  });

  router.get("/", allow("owner", "staff"), (request, response) => {
    // The browser sends Last-Event-ID by itself when it reconnects; the screen sends ?after= the
    // first time. With neither, the feed starts from now
    const resumeFrom = Number(request.get("Last-Event-ID") ?? request.query.after);
    let lastSent = Number.isSafeInteger(resumeFrom)
      ? resumeFrom
      : (gym
          .select({ id: max(doorEvents.id) })
          .from(doorEvents)
          .get()?.id ?? 0);

    response.status(200).set({ "Content-Type": "text/event-stream", Connection: "keep-alive" });
    response.flushHeaders();

    // Ends the stream when the session has ended, telling the screen to show the paused sign-in
    // prompt. True while it is still live
    const live = () => {
      if (stillSignedIn(gym, request)) {
        return true;
      }
      response.end("event: signed_out\ndata: {}\n\n");
      stop();
      return false;
    };
    let lastApprovals = "";
    const sendNew = () => {
      if (!live()) {
        return;
      }
      const approvals = JSON.stringify(waitingRequests(gym, new Date()));
      if (approvals !== lastApprovals) {
        response.write(`event: approvals\ndata: ${approvals}\n\n`);
        lastApprovals = approvals;
      }
      for (const event of doorEventsAfter(gym, localOnly, lastSent, manilaDate(new Date()))) {
        // JSON.stringify writes no line breaks, so one data line holds the whole event. The desk
        // shows each field as text, so a scanned value holding HTML stays text (KTD10)
        response.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
        lastSent = event.id;
      }
    };
    const timer = setInterval(() => {
      if (live()) {
        response.write(": still here\n\n");
      }
    }, SESSION_CHECK_MS);
    const stop = () => {
      clearInterval(timer);
      listeners.delete(sendNew);
    };

    listeners.add(sendNew);
    request.on("close", stop);
    // What arrived since the ID the desk gave
    sendNew();
  });

  return router;
}
