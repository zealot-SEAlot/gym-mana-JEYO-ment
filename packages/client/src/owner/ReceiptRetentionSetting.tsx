// How many days receipt photos are kept (R64, KTD18, U23). The server deletes older ones when it
// starts and every hour (deleteExpiredReceipts), so a smaller number deletes photos for good.
import { receiptRetentionSchema } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api, ApiError } from "../api.ts";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

export function ReceiptRetentionSetting() {
  // What is typed in the box; null until the saved number arrives
  const [days, setDays] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    api<{ days: number }>("/payments/receipt-retention", { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setDays(String(answer.days));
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
    // An empty box becomes 0, which the schema refuses
    const parsed = receiptRetentionSchema.safeParse({ days: Number(days) });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api("/payments/receipt-retention", {
        method: "PATCH",
        body: parsed.data,
        userStarted: true,
      });
      setSaved(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "invalid_request") {
        setFieldErrors((failure.details as { fields: FieldErrors }).fields);
      }
      setError(errorMessage(failure, { invalid_request: "Check the number of days below." }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Receipt photos</h1>
      <p>
        Photos of GCash and Maya receipts are deleted this many days after the payment was entered.
        The payment and its reference number stay.
      </p>
      <p>
        If you lower the number, photos older than it are deleted within an hour. You can&apos;t get
        them back.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      {saved && <p role="status">Number of days saved.</p>}
      {days === null ? (
        error === null && <p>Loading…</p>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            void save(event);
          }}
        >
          <TextField
            label="Days to keep receipt photos"
            type="number"
            inputMode="numeric"
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
            }}
            errors={fieldErrors.days}
          />
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </form>
      )}
    </>
  );
}
