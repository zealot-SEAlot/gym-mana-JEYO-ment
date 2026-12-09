// The door scan screen (R13, R14, KTD4, U22), shown once the tablet is paired (PairPage.tsx). The
// rear camera looks for a QR code several times a second, and a keyboard-style USB or Bluetooth
// scanner works too: it "types" the code and presses Enter. Either way the code goes to
// POST /api/check-ins/scan, and the screen shows the name, the photo when there is one, and the
// result, then clears after 5 seconds so the next person in line doesn't see it.
import type { RejectionReason, ScanResult } from "@jeyos/shared";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { api, ApiError } from "../api.ts";
import { errorMessage } from "../forms.tsx";
import { qrDetector, repeatFilter } from "./scanner.ts";

// About 7 tries a second: quick enough to feel instant, slow enough for an older tablet (KTD4)
const DETECT_EVERY_MS = 150;
// One card held up in front of the camera sends one scan
const REPEAT_MS = 3000;
// How long a result stays on screen before it clears (plan: Risks)
const SHOW_MS = 5000;

// What each refusal means for the person at the door. The desk sees its own words (DoorFeed.tsx)
const REASON_WORDS: Record<RejectionReason, string> = {
  invalid_code: "This code isn't one of ours. Please see the front desk.",
  expired: "Your membership has expired. Please renew at the front desk.",
  already_used_today: "This code was already used today. Please see the front desk.",
  pass_not_valid: "This day pass isn't valid. Please see the front desk.",
};

/** Why the camera didn't start, in words the owner can act on. */
function cameraProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") {
    return "The camera is blocked. Allow the camera for this page in the browser's site settings, then reload. A plugged-in scanner still works.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No camera was found on this tablet. A plugged-in scanner still works.";
  }
  // Also a page opened over plain http://, where the browser gives no camera at all (KTD3)
  return "The camera couldn't start. Reload the page; a plugged-in scanner still works meanwhile.";
}

// What the screen is showing: a scan's answer, or why the scan couldn't be sent
type Shown = { result: ScanResult } | { problem: string } | null;

export function ScanPage({ onUnpaired }: { onUnpaired: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown>(null);
  const [shouldSend] = useState(() => repeatFilter(REPEAT_MS));

  // Called with every code the camera or the scanner reads
  const onRead = useEffectEvent(async (scannedValue: string) => {
    if (!shouldSend(scannedValue, Date.now())) {
      return;
    }
    try {
      const result = await api<ScanResult>("/check-ins/scan", {
        method: "POST",
        body: { scannedValue },
        userStarted: true,
      });
      setShown({ result });
    } catch (error) {
      // The owner revoked this tablet (R42, R51), so it needs a new pairing code
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        onUnpaired();
        return;
      }
      setShown({
        problem: errorMessage(error, {
          too_many_tries: "Too many scans from this tablet. Wait a minute, then scan again.",
        }),
      });
    }
  });

  // The camera, for as long as this screen is open
  useEffect(() => {
    const video = videoRef.current!;
    let closed = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    // Turns the camera off, light included
    const stopCamera = () => {
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
    };
    const start = async () => {
      // The rear camera, the one that faces the person at the door
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      video.srcObject = stream;
      const detector = await qrDetector();
      // The screen closed while the camera or the reader was still starting
      if (closed) {
        stopCamera();
        return;
      }
      // One look at a time, so a slow tablet never piles them up
      let looking = false;
      timer = setInterval(() => {
        if (looking) {
          return;
        }
        looking = true;
        detector
          .detect(video)
          .then(([code]) => {
            if (code !== undefined) {
              void onRead(code.rawValue);
            }
          })
          // Before the first picture arrives there is nothing to look at yet
          .catch(() => undefined)
          .finally(() => {
            looking = false;
          });
      }, DETECT_EVERY_MS);
    };
    start().catch((error: unknown) => {
      // A camera that is on but has no reader would only waste the battery
      stopCamera();
      if (!closed) {
        setCamera(cameraProblem(error));
      }
    });
    return () => {
      closed = true;
      clearInterval(timer);
      stopCamera();
    };
  }, []);

  // A keyboard-style scanner types the code into whatever has focus and presses Enter (KTD4), so
  // the whole page listens; there is no text box for a touch keyboard to pop up over
  useEffect(() => {
    let typed = "";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        if (typed.trim() !== "") {
          void onRead(typed);
        }
        typed = "";
      } else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        typed += event.key;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Each new result starts its own 5 seconds
  useEffect(() => {
    if (shown === null) {
      return;
    }
    const timer = setTimeout(() => {
      setShown(null);
    }, SHOW_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [shown]);

  const result = shown !== null && "result" in shown ? shown.result : null;
  return (
    <>
      <h2>Scan your card</h2>
      <p>Hold your member card or day pass up to the camera.</p>
      {camera !== null && <p role="alert">{camera}</p>}
      <video
        ref={videoRef}
        className="door-camera"
        aria-label="Camera"
        autoPlay
        muted
        playsInline
      />
      {/* Read out by screen readers as each result appears */}
      <div role="status" className="door-result">
        {result !== null && (
          <div className={result.accepted ? "door-accepted" : "door-rejected"}>
            <p className="door-verdict">{result.accepted ? "Welcome!" : "Not accepted"}</p>
            {/* No photo on file shows the name and result only (AE7) */}
            {result.photo !== null && (
              <img
                className="member-photo"
                src={result.photo}
                alt={`Photo of ${result.name ?? "the member"}`}
              />
            )}
            {result.name !== null && <p>{result.name}</p>}
            {result.reason !== null && <p>{REASON_WORDS[result.reason]}</p>}
          </div>
        )}
        {shown !== null && "problem" in shown && <p>{shown.problem}</p>}
      </div>
    </>
  );
}
