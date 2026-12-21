// The optional photo of a customer's GCash or Maya receipt (R64, U23), shown after a renewal, a
// day pass, or a sale is saved. The payment is saved first and the photo added after, as with
// member photos (PhotoForm), so a refused or skipped photo never undoes the payment. Cash has no
// e-wallet receipt, so nothing shows for it.
import type { PaymentMethod } from "@jeyos/shared";
import { useState } from "react";
import type { FormEvent } from "react";

import { api } from "../api.ts";
import { errorMessage } from "../forms.tsx";

export function ReceiptPhoto({ paymentId, method }: { paymentId: number; method: PaymentMethod }) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Counts saves, so the link shows the newest receipt after a replacement, not the browser's copy
  const [saved, setSaved] = useState(0);

  if (method === "cash") {
    return null;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (photo === null) {
      setError("Take or choose a photo of the receipt first, or skip it.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api(`/payments/${String(paymentId)}/receipt`, {
        method: "POST",
        body: photo,
        userStarted: true,
      });
      setSaved((count) => count + 1);
    } catch (failure) {
      setError(
        errorMessage(failure, {
          not_a_photo: "That file isn't a photo. Use a JPEG, PNG, or WebP picture.",
          // express.raw stops at 10 MB with 413, which errors.ts sends as bad_request
          bad_request: "That photo is too big. Use one under 10 MB.",
          payment_voided: "This payment was voided, so it can't take a receipt.",
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h2>Receipt photo (optional)</h2>
      <p>
        Photograph the customer's receipt after you find the payment in the gym's e-wallet account.
        The owner checks it at closing.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      {saved > 0 && (
        <p role="status">
          Receipt saved.{" "}
          <a
            href={`/api/payments/${String(paymentId)}/receipt?v=${String(saved)}`}
            target="_blank"
            rel="noreferrer"
          >
            View receipt
          </a>
        </p>
      )}
      <label>
        Take or choose a photo of the receipt
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          onChange={(event) => {
            setPhoto(event.target.files?.[0] ?? null);
          }}
        />
      </label>
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : saved > 0 ? "Replace receipt" : "Save receipt"}
      </button>
    </form>
  );
}
