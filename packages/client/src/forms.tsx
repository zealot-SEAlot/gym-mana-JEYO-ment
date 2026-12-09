// Pieces every form uses: a labelled text field that shows its own error messages, and the step that
// groups a shared schema's complaints by field. Sign-in, setup, staff, and pairing forms all use them.
import { PAYMENT_METHODS } from "@jeyos/shared";
import type { PaymentMethod } from "@jeyos/shared";
import { useId } from "react";
import type { InputHTMLAttributes } from "react";

import { ApiError } from "./api.ts";

/**
 * The sentence to show for a failed request. words gives this screen's sentences for the server's
 * error codes it expects, such as { sign_in_name_taken: "..." }; anything else gets a general one.
 */
export function errorMessage(error: unknown, words: Partial<Record<string, string>> = {}): string {
  if (error instanceof ApiError) {
    const sentence = words[error.code];
    if (sentence !== undefined) {
      return sentence;
    }
    // Sign-in names, recovery codes, and pairing codes all lock for a while after five wrong tries
    if (error.code === "too_many_tries") {
      const minutes = Math.ceil((error.retryAfterSeconds ?? 60) / 60);
      return `Too many wrong tries. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
    }
    // Any screen that saves a record can meet the clock guard (KTD7, R56)
    if (error.code === "clock_behind") {
      return "The gym PC's clock is earlier than the last saved record, so nothing was saved. Ask the owner to set the PC's date and time, then confirm it on the Clock screen.";
    }
    if (error.code === "server_unreachable") {
      return "Can't reach the gym PC. Check that it is on and that this device is on the gym Wi-Fi.";
    }
  }
  return "Something went wrong. Try again.";
}

// How each payment method is named on the payment forms: renewals (U7), day passes (U9), and
// payment corrections (U12)
export const METHOD_WORDS: Record<PaymentMethod, string> = {
  cash: "Cash",
  gcash: "GCash",
  maya: "Maya",
};

/** "2026-10-30" as "October 30, 2026": a Manila calendar day, whatever time zone the device uses. */
export function longDate(day: string): string {
  return new Date(`${day}T00:00:00+08:00`).toLocaleDateString("en-PH", {
    dateStyle: "long",
    timeZone: "Asia/Manila",
  });
}

const gymClock = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", timeStyle: "short" });

/** A stored UTC time as the gym's clock shows it, like "6:05 PM" (KTD7). */
export function gymTime(utc: string): string {
  return gymClock.format(new Date(utc));
}

/** Whole centavos as pesos to type into a price box, like 80050 as "800.50": no ₱ sign, no commas. */
export function pesosText(centavos: number): string {
  return `${String(Math.trunc(centavos / 100))}.${String(centavos % 100).padStart(2, "0")}`;
}

/**
 * Each field's messages, keyed by field name. The server's "invalid_request" details use the same
 * shape ({ fields: FieldErrors }), so a screen can show either one the same way.
 */
export type FieldErrors = Partial<Record<string, string[]>>;

// What a shared schema's safeParse says about one complaint
type Issue = { path: readonly PropertyKey[]; message: string };

/** Any shared schema's safeParse result, whichever form it checked. */
export type Checked =
  { success: true; data: unknown } | { success: false; error: { issues: readonly Issue[] } };

/** Groups a failed safeParse's issues by the field each one names. */
export function fieldErrorsOf(issues: readonly Issue[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const { path, message } of issues) {
    (errors[String(path[0])] ??= []).push(message);
  }
  return errors;
}

/**
 * A text input with its label and its error messages. The label wraps the input, so a screen
 * reader reads the label, and tests find the input by it. aria-describedby makes the screen reader
 * read the error too.
 */
export function TextField({
  label,
  errors = [],
  ...input
}: { label: string; errors?: string[] | undefined } & InputHTMLAttributes<HTMLInputElement>) {
  const errorId = useId();
  const hasErrors = errors.length > 0;
  return (
    <div className="field">
      <label>
        {label}
        <input
          {...input}
          aria-invalid={hasErrors}
          aria-describedby={hasErrors ? errorId : undefined}
        />
      </label>
      {hasErrors && (
        <p id={errorId} className="field-error">
          {errors.join(" ")}
        </p>
      )}
    </div>
  );
}

/**
 * The paper log's date and time on the screens that type in a power cut's paper records (R46,
 * U13). The box gives a Manila wall-clock time like "2026-09-30T17:00"; the server reads it as
 * Manila time whatever time zone this device is set to.
 */
export function PaperTimeField({
  value,
  onChange,
  errors,
}: {
  value: string;
  onChange: (value: string) => void;
  errors?: string[] | undefined;
}) {
  return (
    <TextField
      label="Time on the paper log"
      type="datetime-local"
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      errors={errors}
    />
  );
}

// What every paper log screen says when the R48 window refuses a record. The server lists every
// refused paper record in the owner's daily report, so staff keep the paper page and move on
export const BACK_ENTRY_WORDS: Partial<Record<string, string>> = {
  entry_needs_owner:
    "This is more than 24 hours old, so only the owner can enter it. Keep the paper page for the owner; the daily report lists this try.",
  entry_in_future: "That time hasn't happened yet. Check the date and time on the paper log.",
};

/**
 * The "Paid by" box and, for GCash or Maya, the reference number box, as every form that takes
 * money shows them (R27). The rules themselves live in paymentSchema (shared).
 */
export function PaidBy({
  method,
  onMethod,
  referenceNumber,
  onReferenceNumber,
  errors,
}: {
  method: PaymentMethod;
  onMethod: (method: PaymentMethod) => void;
  referenceNumber: string;
  onReferenceNumber: (referenceNumber: string) => void;
  errors?: string[] | undefined;
}) {
  return (
    <>
      <label>
        Paid by
        <select
          value={method}
          onChange={(event) => {
            onMethod(event.target.value as PaymentMethod);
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
            onReferenceNumber(event.target.value);
          }}
          errors={errors}
        />
      )}
    </>
  );
}
