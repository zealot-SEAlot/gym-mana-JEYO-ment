// The owner's Clock screen (KTD7, R56). After a power cut the PC's clock can reset to an earlier
// date. The server then refuses new records, so nothing is filed under the wrong day, until the
// owner sets the right date and time in Windows and confirms it here.
import { useCallback, useEffect, useState } from "react";

import { api } from "../api.ts";
import { errorMessage } from "../forms.tsx";

// The answer to GET /api/clock and POST /api/clock/confirm. Times are UTC text
interface ClockState {
  now: string;
  latestEnteredAt: string | null;
  behind: boolean;
  confirmedAt: string | null;
}

// Shown in gym time, whatever time zone this device is set to (KTD7)
const gymTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "full",
  timeStyle: "short",
});

function shown(utc: string): string {
  return gymTime.format(new Date(utc));
}

export function ClockPage() {
  const [clock, setClock] = useState<ClockState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setClock(await api<ClockState>("/clock", { userStarted: true }));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(now: string) {
    // A wrong date confirmed here files every new record under that wrong day, so the owner
    // reads the date once more first
    if (!window.confirm(`Is it really ${shown(now)}?`)) {
      return;
    }
    setBusy(true);
    try {
      setClock(await api<ClockState>("/clock/confirm", { method: "POST", userStarted: true }));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Clock</h1>
      {error !== null && <p role="alert">{error}</p>}
      {clock === null ? (
        error === null && <p>Loading…</p>
      ) : (
        <>
          <p>
            The gym PC says it is <strong>{shown(clock.now)}</strong>.
          </p>
          {clock.behind ? (
            <p role="alert">
              The clock is earlier than the last saved record (
              {shown(clock.latestEnteredAt ?? clock.now)}), so nothing new can be saved. Set the
              right date and time in Windows first, then reload this screen and confirm.
            </p>
          ) : (
            <p role="status">The clock looks right. New records can be saved.</p>
          )}
          {clock.confirmedAt !== null && <p>Last confirmed {shown(clock.confirmedAt)}.</p>}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void confirm(clock.now);
            }}
          >
            {busy ? "Confirming…" : "The date and time are right"}
          </button>
        </>
      )}
    </>
  );
}
