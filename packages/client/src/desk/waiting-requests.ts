// The requests waiting for staff approval (R66, U24), kept live for every signed-in screen: the menu
// shows the count, the shell plays the sound, and the Approvals screen shows the list.
import type { WaitingRequest } from "@jeyos/shared";
import { createContext, use, useEffect, useState } from "react";

import { feedSignedOut } from "../api.ts";
import { chime } from "./chime.ts";

export const DOOR_FEED_PATH = "/desk/door-feed";

/** null until the desk feed has sent the first list. */
export const WaitingRequestsContext = createContext<WaitingRequest[] | null>(null);

export function useWaitingRequests(): WaitingRequest[] | null {
  return use(WaitingRequestsContext);
}

/**
 * Listens to the desk feed's "approvals" event while someone is signed in, and chimes for each
 * request not seen before. The browser reopens the feed by itself, and the server then sends the
 * current list, so nothing is missed.
 * ponytail: the Door feed screen opens a second stream for its scans. Browsers allow 6 per site
 * over HTTP/1.1; share one stream if a desk ever keeps that many tabs open.
 */
export function useLiveWaitingRequests(signedIn: boolean): WaitingRequest[] | null {
  const [waiting, setWaiting] = useState<WaitingRequest[] | null>(null);

  useEffect(() => {
    if (!signedIn) {
      return;
    }
    const seen = new Set<number>();
    const source = new EventSource("/api/desk-feed");
    const onList = (message: MessageEvent<string>) => {
      const list = JSON.parse(message.data) as WaitingRequest[];
      if (list.some(({ id }) => !seen.has(id))) {
        chime();
      }
      for (const { id } of list) {
        seen.add(id);
      }
      setWaiting(list);
    };
    const onSignedOut = () => {
      source.close();
      // The door feed shows the sign-in screen itself, after noting the last scan it showed
      if (window.location.pathname !== DOOR_FEED_PATH) {
        feedSignedOut();
      }
    };
    source.addEventListener("approvals", onList);
    source.addEventListener("signed_out", onSignedOut);
    return () => {
      source.removeEventListener("approvals", onList);
      source.removeEventListener("signed_out", onSignedOut);
      source.close();
      setWaiting(null);
    };
  }, [signedIn]);

  return waiting;
}
