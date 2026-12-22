// The requests waiting for a staff answer (R65, R66, U24). For now each is a walk-in's day pass from
// the door tablet: staff look at the receipt photo, find the payment in the gym's own GCash or Maya
// account, then approve or reject. A receipt photo alone proves nothing, since it is easy to edit.
import { rejectRequestSchema } from "@jeyos/shared";
import type { WaitingRequest } from "@jeyos/shared";
import { useState } from "react";
import type { FormEvent } from "react";

import { api } from "../api.ts";
import { errorMessage, fieldErrorsOf, gymTime, METHOD_WORDS, TextField } from "../forms.tsx";
import { useWaitingRequests } from "./waiting-requests.ts";

const REFUSALS = {
  request_already_answered: "Another desk already answered this request.",
  request_expired: "This request expired. Sell the day pass at the desk instead.",
  reference_on_file:
    "This reference number is already on another payment. Check the receipt, then reject the request.",
};

export function Approvals() {
  const waiting = useWaitingRequests();
  // What just happened, since an answered request leaves the list
  const [done, setDone] = useState<string | null>(null);

  return (
    <>
      <h1>Approvals</h1>
      <p>
        Find each payment in the gym&apos;s own GCash or Maya account before you approve it. A
        receipt photo can be edited.
      </p>
      {done !== null && <p role="status">{done}</p>}
      {waiting === null ? (
        <p className="loading">Loading…</p>
      ) : waiting.length === 0 ? (
        <p className="empty">Nothing is waiting for approval.</p>
      ) : (
        <ul className="approvals" aria-label="Waiting requests, oldest first">
          {waiting.map((request) => (
            <li key={request.id}>
              <Request request={request} onDone={setDone} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Request({
  request,
  onDone,
}: {
  request: WaitingRequest;
  onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [reasonErrors, setReasonErrors] = useState<string[]>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const receipt = `/api/approvals/${String(request.id)}/receipt`;

  async function answer(path: "approve" | "reject", body: unknown, message: string) {
    setError(null);
    setBusy(true);
    try {
      await api(`/approvals/${String(request.id)}/${path}`, {
        method: "POST",
        body,
        userStarted: true,
      });
      // The desk feed takes the request off the list
      onDone(message);
    } catch (failure) {
      setError(errorMessage(failure, REFUSALS));
    } finally {
      setBusy(false);
    }
  }

  function reject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = rejectRequestSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonErrors(fieldErrorsOf(parsed.error.issues).reason);
      return;
    }
    setReasonErrors(undefined);
    void answer("reject", parsed.data, "Rejected. The tablet shows the walk-in your reason.");
  }

  return (
    <>
      <a href={receipt} target="_blank" rel="noreferrer" className="approval-receipt">
        <img src={receipt} alt={`Receipt for ${request.referenceNumber}. Opens full size`} />
      </a>
      <div className="approval-details">
        <h2>Day pass</h2>
        <dl>
          <dt>Paid by</dt>
          <dd>{METHOD_WORDS[request.method]}</dd>
          <dt>Reference number</dt>
          <dd>{request.referenceNumber}</dd>
          <dt>Sent</dt>
          <dd>
            {gymTime(request.requestedAt)}, expires at {gymTime(request.expiresAt)}
          </dd>
        </dl>
        {error !== null && <p role="alert">{error}</p>}
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => {
            void answer(
              "approve",
              undefined,
              "Approved. The tablet shows the walk-in their day pass.",
            );
          }}
        >
          Payment received, approve
        </button>
        <form onSubmit={reject}>
          <TextField
            label="Reason to reject, shown to the walk-in"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
            }}
            errors={reasonErrors}
          />
          <button type="submit" className="secondary" disabled={busy}>
            Reject
          </button>
        </form>
      </div>
    </>
  );
}
