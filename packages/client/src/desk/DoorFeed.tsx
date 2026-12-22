// The desk's live door feed (R14, R16, KTD10, U5b): every door scan appears here within a moment,
// with the person's name, photo, and result, so staff can spot a shared code (AE2) and let a
// member in for a second visit with "Check in anyway" (AE1). It loads today's scans first, then
// listens to GET /api/desk-feed, which the browser reopens by itself if the connection drops.
import type { DoorEvent, RejectionReason } from "@jeyos/shared";
import { useEffect, useState } from "react";

import { api, ApiError, feedSignedOut } from "../api.ts";
import { errorMessage } from "../forms.tsx";
import { ClosingPrompt } from "../print/ClosingList.tsx";

// What each refusal means for staff at the desk
export const REASON_WORDS: Record<RejectionReason, string> = {
  invalid_code: "Invalid code. Ask who they are.",
  expired: "Membership expired. Renew it before they go in.",
  already_used_today: "Already used today.",
  // Already used at the door today, bought on another day, or voided. Staff can let a walk-in
  // back in on today's pass with "Check in anyway" (R20)
  pass_not_valid: "Day pass not valid.",
};

// The rejections staff can let in from the feed: a member's second visit, and a walk-in coming
// back on their day pass (R16, R20). The server decides whether it may, for instance not a pass
// bought yesterday
const OVERRIDABLE: readonly (RejectionReason | null)[] = ["already_used_today", "pass_not_valid"];

// Times are stored in UTC and shown in gym time (KTD7)
const gymTime = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", timeStyle: "short" });

// The last scan this page showed when the feed paused. Kept outside the screen, because signing
// in again replaces the screen; the new one marks every scan after it (KTD10)
let pausedAfter: number | null = null;

export function DoorFeed() {
  const [events, setEvents] = useState<DoorEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read once: the scans after this ID arrived while the desk was signed out
  const [missedAfter] = useState(() => {
    const after = pausedAfter;
    pausedAfter = null;
    return after;
  });

  useEffect(() => {
    let source: EventSource | null = null;
    let ignore = false;
    let lastId = 0;
    const onScan = (message: MessageEvent<string>) => {
      const event = JSON.parse(message.data) as DoorEvent;
      lastId = event.id;
      // The server never sends one twice, but a reload racing the stream could
      setEvents((shown) =>
        shown?.some((old) => old.id === event.id) === true ? shown : [...(shown ?? []), event],
      );
    };
    const onSignedOut = () => {
      source?.close();
      pausedAfter = lastId;
      feedSignedOut();
    };
    // Opening the screen is something the user did, so it counts as activity; the stream doesn't
    api<DoorEvent[]>("/desk-feed/today", { userStarted: true })
      .then((today) => {
        if (ignore) {
          return;
        }
        setEvents(today);
        lastId = today.at(-1)?.id ?? 0;
        // From the last scan loaded, so nothing between the two requests is missed
        source = new EventSource(`/api/desk-feed?after=${lastId}`);
        source.addEventListener("message", onScan);
        source.addEventListener("signed_out", onSignedOut);
      })
      .catch((caught: unknown) => {
        if (!ignore) {
          setError(errorMessage(caught));
        }
      });
    return () => {
      ignore = true;
      source?.removeEventListener("message", onScan);
      source?.removeEventListener("signed_out", onSignedOut);
      source?.close();
    };
  }, []);

  async function override(event: DoorEvent) {
    setError(null);
    const markOverridden = () => {
      setEvents((shown) =>
        (shown ?? []).map((old) => (old.id === event.id ? { ...old, overridden: true } : old)),
      );
    };
    try {
      await api("/check-ins/overrides", {
        method: "POST",
        body: { rejectionId: event.rejectionId },
        userStarted: true,
      });
      markOverridden();
    } catch (caught) {
      // Another desk got there first: the member is in either way
      if (caught instanceof ApiError && caught.code === "already_overridden") {
        markOverridden();
        return;
      }
      setError(
        errorMessage(caught, {
          expired: `${event.name ?? "This member"}'s membership has expired. Renew it first.`,
          pass_not_valid:
            "This day pass isn't for today, or it was voided. Sell a new pass before they go in.",
          not_overridable: "This scan can't be overridden any more. Check them in by name.",
        }),
      );
    }
  }

  return (
    <>
      <h1>Door feed</h1>
      {/* The desk keeps this screen open, so it asks for the power-cut list here (R45, U13) */}
      <ClosingPrompt />
      {error !== null && <p role="alert">{error}</p>}
      {missedAfter !== null && (
        <p role="status">
          Scans marked "While you were signed out" came in while the feed was paused.
        </p>
      )}
      {events === null ? (
        <p className="loading">Loading…</p>
      ) : events.length === 0 ? (
        <p>No scans at the door yet today.</p>
      ) : (
        <ul className="door-feed" aria-label="Door scans, newest first">
          {[...events].reverse().map((event) => {
            const missed = missedAfter !== null && event.id > missedAfter;
            return (
              <li key={event.id} className={missed ? "door-event door-event-missed" : "door-event"}>
                {event.hasPhoto && event.memberId !== null && (
                  <img
                    className="member-photo"
                    src={`/api/members/${event.memberId}/photo`}
                    alt={`Photo of ${event.name ?? "the member"}`}
                  />
                )}
                <p>
                  <strong>{event.name ?? (event.dayPass ? "Day pass" : "Unknown code")}</strong> at{" "}
                  {gymTime.format(new Date(event.at))}
                </p>
                <p className={event.reason === null ? "door-event-in" : "door-event-out"}>
                  {event.reason === null ? "Accepted" : `Rejected: ${REASON_WORDS[event.reason]}`}
                </p>
                {/* Plain text only: a scanned value can hold anything, HTML included (KTD10) */}
                {event.memberId === null && !event.dayPass && event.scannedValue !== null && (
                  <p>Scanned: {event.scannedValue}</p>
                )}
                {missed && <p className="door-event-tag">While you were signed out</p>}
                {OVERRIDABLE.includes(event.reason) &&
                  (event.overridden ? (
                    <p>Checked in at the desk.</p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        void override(event);
                      }}
                    >
                      Check in anyway
                    </button>
                  ))}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
