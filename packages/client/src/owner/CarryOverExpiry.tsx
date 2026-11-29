// The owner enters an existing member's expiry date from the logbook or wall list (R44, U4c). Shown
// only on the owner's "Add existing member" screen; the server refuses it from staff anyway (R4).
import { carryOverExpirySchema } from "@jeyos/shared";
import { useState } from "react";
import type { FormEvent } from "react";

import { api } from "../api.ts";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

// "2026-10-30" as "October 30, 2026": a Manila calendar day, whatever time zone the device uses
function longDate(day: string): string {
  return new Date(`${day}T00:00:00+08:00`).toLocaleDateString("en-PH", {
    dateStyle: "long",
    timeZone: "Asia/Manila",
  });
}

export function CarryOverExpiry({ memberId, name }: { memberId: number; name: string }) {
  const [expiresOn, setExpiresOn] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = carryOverExpirySchema.safeParse({ expiresOn });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api(`/members/${memberId}/carried-over-expiry`, {
        method: "POST",
        body: parsed.data,
        userStarted: true,
      });
      setSaved(parsed.data.expiresOn);
    } catch (failure) {
      setError(
        errorMessage(failure, {
          // Only one carried-over date per member (KTD8); a wrong one is voided first (U12)
          already_carried_over:
            "This member already has a carried-over date. Void the wrong one before entering it again.",
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  if (saved !== null) {
    return (
      <p role="status">
        {name} is active through {longDate(saved)}, carried over from the logbook.
      </p>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h2>Expiry date from the logbook</h2>
      <p>The member's last active day, as written in the logbook or on the wall list.</p>
      {error !== null && <p role="alert">{error}</p>}
      <TextField
        label="Last active day"
        name="expiresOn"
        type="date"
        value={expiresOn}
        onChange={(event) => {
          setExpiresOn(event.target.value);
        }}
        errors={fieldErrors.expiresOn}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save expiry date"}
      </button>
    </form>
  );
}
