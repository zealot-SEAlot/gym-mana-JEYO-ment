// The owner's erasure of a former member on request (R62, U8), on the member's page. It can't be
// undone, so the owner types a reason and confirms. Shown only to the owner; the server refuses
// staff anyway (KTD6).
import { eraseMemberSchema } from "@jeyos/shared";
import { useState } from "react";
import type { FormEvent } from "react";

import { api } from "../api.ts";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

export function EraseMember({
  memberId,
  name,
  onErased,
}: {
  memberId: number;
  name: string;
  onErased: () => void;
}) {
  const [reason, setReason] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function erase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = eraseMemberSchema.safeParse({ reason });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    if (
      !window.confirm(
        `Erase ${name} for good? Their name, contact details, photo, and code are deleted and can't be brought back.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await api(`/members/${String(memberId)}/erasure`, {
        method: "POST",
        body: parsed.data,
        userStarted: true,
      });
      onErased();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void erase(event);
      }}
    >
      <h2>Erase this member</h2>
      <p>
        For a former member who asks to be forgotten. Their payments and check-ins stay in the
        reports, without a name.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      <TextField
        label="Reason (no names)"
        autoComplete="off"
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
        }}
        errors={fieldErrors.reason}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Erasing…" : `Erase ${name}`}
      </button>
    </form>
  );
}
