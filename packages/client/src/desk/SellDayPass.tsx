// Selling a walk-in a day pass at the desk (R19, F2, U9). The walk-in pays first; staff choose cash,
// GCash, or Maya and type the e-wallet reference number from the receipt. The price is the owner's
// setting, shown here and charged by the server, never typed (R4). Once sold, the screen shows the
// slip to print or for the walk-in to photograph, good for one door entry that day (R20).
// With afterOutage, it types in a pass sold during a power cut from the paper log, at the paper's
// time, and prints no slip: the walk-in already went in while the system was down (U13).
import { formatCentavos, PAYMENT_METHODS, paperDayPassSchema, paymentSchema } from "@jeyos/shared";
import type { PaymentMethod } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api, ApiError } from "../api.ts";
import {
  BACK_ENTRY_WORDS,
  errorMessage,
  fieldErrorsOf,
  longDate,
  METHOD_WORDS,
  PaperTimeField,
  TextField,
} from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";
import { DayPassSlip } from "../print/DayPassSlip.tsx";

// What POST /api/day-passes answers
interface Sold {
  id: number;
  validOn: string;
  amountCentavos: number;
}

export function SellDayPass({ afterOutage = false }: { afterOutage?: boolean }) {
  const [sold, setSold] = useState<Sold | null>(null);

  return (
    <>
      {afterOutage ? <h2>A walk-in's day pass</h2> : <h1>Sell a day pass</h1>}
      {sold === null ? (
        <SellForm onSold={setSold} afterOutage={afterOutage} />
      ) : afterOutage ? (
        <>
          <p role="status">
            Paper day pass for {longDate(sold.validOn)} saved, {formatCentavos(sold.amountCentavos)}
            .
          </p>
          <button
            type="button"
            onClick={() => {
              setSold(null);
            }}
          >
            Enter another day pass
          </button>
        </>
      ) : (
        <>
          <p role="status">Day pass sold for {formatCentavos(sold.amountCentavos)}.</p>
          <DayPassSlip
            dayPassId={sold.id}
            validOn={sold.validOn}
            amountCentavos={sold.amountCentavos}
          />
          <button
            type="button"
            onClick={() => {
              setSold(null);
            }}
          >
            Sell another day pass
          </button>
        </>
      )}
    </>
  );
}

function SellForm({ onSold, afterOutage }: { onSold: (sold: Sold) => void; afterOutage: boolean }) {
  const [paperTime, setPaperTime] = useState("");
  const [priceCentavos, setPriceCentavos] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    // U7's route, where the owner also sets the price; staff may read it
    api<{ priceCentavos: number }>("/plans/day-pass-price", { userStarted: true })
      .then(({ priceCentavos }) => {
        if (!ignore) {
          setPriceCentavos(priceCentavos);
        }
      })
      .catch((caught: unknown) => {
        if (!ignore) {
          setFormError(errorMessage(caught));
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  async function sell(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    // Cash has no reference, so the box's text isn't sent for it
    const payment = { method, referenceNumber: method === "cash" ? null : referenceNumber };
    const parsed = afterOutage
      ? paperDayPassSchema.safeParse({ ...payment, occurredAt: paperTime })
      : paymentSchema.safeParse(payment);
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      onSold(
        await api<Sold>(afterOutage ? "/outage/day-passes" : "/day-passes", {
          method: "POST",
          body: parsed.data,
          userStarted: true,
        }),
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === "reference_on_file") {
        setFieldErrors({
          referenceNumber: [
            "This reference number is already on file. Check the receipt, or ask the owner.",
          ],
        });
      } else if (error instanceof ApiError && error.code === "invalid_request") {
        setFieldErrors((error.details as { fields: FieldErrors }).fields);
      } else {
        setFormError(errorMessage(error, afterOutage ? BACK_ENTRY_WORDS : {}));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void sell(event);
      }}
    >
      {formError !== null && <p role="alert">{formError}</p>}
      {afterOutage && (
        <PaperTimeField value={paperTime} onChange={setPaperTime} errors={fieldErrors.occurredAt} />
      )}
      <p>
        {priceCentavos === null
          ? "Loading the price…"
          : `Price: ${formatCentavos(priceCentavos)}. Take the payment first.`}
      </p>
      {/* The same "Paid by" box as the Renew screen (U7) */}
      <label>
        Paid by
        <select
          value={method}
          onChange={(event) => {
            setMethod(event.target.value as PaymentMethod);
          }}
        >
          {PAYMENT_METHODS.map((name) => (
            <option key={name} value={name}>
              {METHOD_WORDS[name]}
            </option>
          ))}
        </select>
      </label>
      {method !== "cash" && (
        <TextField
          label="Reference number"
          name="referenceNumber"
          autoComplete="off"
          value={referenceNumber}
          onChange={(event) => {
            setReferenceNumber(event.target.value);
          }}
          errors={fieldErrors.referenceNumber}
        />
      )}
      <button type="submit" disabled={busy || priceCentavos === null}>
        {busy ? "Selling…" : afterOutage ? "Save paper day pass" : "Sell day pass"}
      </button>
    </form>
  );
}
