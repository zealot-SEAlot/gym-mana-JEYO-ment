// The owner's "replace every code" action (R9, KTD13, U8), for when the online copy is ever exposed:
// every member gets a new code at once, and every old card stops opening the door.
import { useState } from "react";

import { api } from "../api.ts";
import { errorMessage } from "../forms.tsx";

export function MemberCodesPage() {
  const [replaced, setReplaced] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function replaceAll() {
    if (
      !window.confirm(
        "Replace every member's code? Every card stops opening the door now, and each member needs a new card.",
      )
    ) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const answer = await api<{ replaced: number }>("/members/codes", {
        method: "POST",
        userStarted: true,
      });
      setReplaced(answer.replaced);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Member codes</h1>
      <p>
        Use this only if the online copy of the gym's data may have been seen by someone else. Every
        member gets a new code, and the old cards stop working. Print each member a new card from
        their member page when they next come in.
      </p>
      {replaced !== null && (
        <p role="status">
          Replaced {replaced} code{replaced === 1 ? "" : "s"}. Print each member a new card from
          their member page.
        </p>
      )}
      {error !== null && <p role="alert">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void replaceAll();
        }}
      >
        {busy ? "Replacing…" : "Replace every member's code"}
      </button>
    </>
  );
}
