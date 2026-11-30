// The owner's closing time (R45, KTD18, U13). From this time each evening the desk is asked to
// print the member list for a power cut, and U11's daily report counts a back-entry, void, or
// correction recorded after it as a change after closing (R61).
import { closingTimeSchema } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api, ApiError } from "../api.ts";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

export function ClosingTimeSetting() {
  const [closingTime, setClosingTime] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    api<{ closingTime: string }>("/outage/closing-time", { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setClosingTime(answer.closingTime);
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setError(errorMessage(failure));
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const parsed = closingTimeSchema.safeParse({ closingTime });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api("/outage/closing-time", { method: "PATCH", body: parsed.data, userStarted: true });
      setSaved(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "invalid_request") {
        setFieldErrors((failure.details as { fields: FieldErrors }).fields);
      }
      setError(errorMessage(failure, { invalid_request: "Check the time below." }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Closing time</h1>
      <p>
        From this time each evening, the desk is asked to print the member list for a power cut.
        Paper records, voids, and corrections saved after it mark that day's report as changed after
        closing.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      {saved && <p role="status">Closing time saved.</p>}
      {closingTime === null ? (
        error === null && <p>Loading…</p>
      ) : (
        <form
          onSubmit={(event) => {
            void save(event);
          }}
        >
          <TextField
            label="Closing time"
            type="time"
            value={closingTime}
            onChange={(event) => {
              setClosingTime(event.target.value);
            }}
            errors={fieldErrors.closingTime}
          />
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </form>
      )}
    </>
  );
}
