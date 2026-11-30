// The owner's corrections screen (R41, U12): one day's sales, payments, check-ins, day passes,
// restocks, and carried-over dates, grouped by type, with a search by member and by the staff
// account that entered them (U12 step 5). Each record can be voided with a reason, and a payment's
// method and reference number corrected. The server does the work through each record's own
// service, so the stock, expiries, and that day's report all follow (KTD19, R61). Opened from the
// menu, or from the daily report as /owner/corrections?date=2026-09-15. Owner only; the server
// refuses staff anyway (KTD6).
import {
  correctPaymentSchema,
  formatCentavos,
  manilaDate,
  PAYMENT_METHODS,
  voidSchema,
} from "@jeyos/shared";
import type { PaymentMethod } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useSearchParams } from "react-router";

import { api, ApiError } from "../api.ts";
import {
  errorMessage,
  fieldErrorsOf,
  gymTime,
  longDate,
  METHOD_WORDS,
  TextField,
} from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

interface Entered {
  id: number;
  occurredAt: string;
  voided: boolean;
  // Empty for a door check-in, which no account enters (R18)
  enteredByName: string | null;
}

interface Paid {
  amountCentavos: number;
  method: PaymentMethod;
  referenceNumber: string | null;
}

// Names are null for a member erased since (R62), and for a record with no member
interface Named {
  memberId: number | null;
  name: string | null;
}

/** GET /api/corrections?date=, as the server sends it. */
export interface CorrectionsDay {
  manilaDate: string;
  payments: (Entered & Paid & Named & { kind: "membership" | "day_pass" | "sale" })[];
  sales: (Entered & Named & { items: string; totalCentavos: number })[];
  checkIns: (Entered &
    Named & {
      kind: "scan_using" | "override";
      source: "door" | "desk";
      dayPassId: number | null;
    })[];
  dayPasses: (Entered & { amountCentavos: number })[];
  restocks: (Entered & { name: string; quantity: number; amountPaidCentavos: number | null })[];
  carriedOverExpiries: (Entered & Named & { expiresOn: string })[];
}

/** One record on the screen, whatever its type. */
interface Row {
  // The kind's name in the void route's address, like "sales"
  records: string;
  id: number;
  text: string;
  memberName: string | null;
  enteredByName: string | null;
  voided: boolean;
  // Payments only: how it was paid, for the correction form
  paid?: Paid;
}

const KIND_WORDS = { membership: "Renewal", day_pass: "Day pass", sale: "Sale" } as const;

const paidHow = (paid: Pick<Paid, "method" | "referenceNumber">) =>
  `${METHOD_WORDS[paid.method]}${paid.referenceNumber === null ? "" : ` ref ${paid.referenceNumber}`}`;
// A record that names a member who has since been erased (R62)
const memberOf = (row: Named) => (row.memberId === null ? null : (row.name ?? "Erased member"));
const withMember = (text: string, row: Named) => {
  const member = memberOf(row);
  return member === null ? text : `${text}, ${member}`;
};

/** Every group in screen order, each record as one row. */
function groupsOf(day: CorrectionsDay): { title: string; rows: Row[] }[] {
  const row = (records: string, record: Entered, text: string, member: Named | null): Row => ({
    records,
    id: record.id,
    text: `${text}, by ${record.enteredByName ?? "the door tablet"}`,
    memberName: member === null ? null : memberOf(member),
    enteredByName: record.enteredByName,
    voided: record.voided,
  });
  return [
    {
      title: "Payments",
      rows: day.payments.map((payment) => ({
        ...row(
          "payments",
          payment,
          withMember(
            `${gymTime(payment.occurredAt)} ${KIND_WORDS[payment.kind]}, ${formatCentavos(payment.amountCentavos)}, ${paidHow(payment)}`,
            payment,
          ),
          payment,
        ),
        paid: payment,
      })),
    },
    {
      title: "Sales",
      rows: day.sales.map((sale) =>
        row(
          "sales",
          sale,
          withMember(
            `${gymTime(sale.occurredAt)} ${sale.items}, ${formatCentavos(sale.totalCentavos)}`,
            sale,
          ),
          sale,
        ),
      ),
    },
    {
      title: "Check-ins",
      rows: day.checkIns.map((visit) =>
        row(
          "check-ins",
          visit,
          `${gymTime(visit.occurredAt)} ${memberOf(visit) ?? `Day pass ${String(visit.dayPassId)}`}, ${visit.source === "door" ? "at the door" : "at the desk"}${visit.kind === "override" ? ", let in anyway" : ""}`,
          visit,
        ),
      ),
    },
    {
      title: "Day passes",
      rows: day.dayPasses.map((pass) =>
        row(
          "day-passes",
          pass,
          `${gymTime(pass.occurredAt)} Day pass ${String(pass.id)}, ${formatCentavos(pass.amountCentavos)}`,
          null,
        ),
      ),
    },
    {
      title: "Restocks",
      rows: day.restocks.map((restock) =>
        row(
          "restocks",
          restock,
          `${gymTime(restock.occurredAt)} ${restock.name} + ${String(restock.quantity)}${restock.amountPaidCentavos === null ? "" : `, paid ${formatCentavos(restock.amountPaidCentavos)}`}`,
          null,
        ),
      ),
    },
    {
      title: "Carried-over dates",
      rows: day.carriedOverExpiries.map((entry) =>
        row(
          "carried-over-expiries",
          entry,
          `${memberOf(entry) ?? ""}, active through ${longDate(entry.expiresOn)}`,
          null,
        ),
      ),
    },
  ];
}

export function CorrectionsPage() {
  const [params, setParams] = useSearchParams();
  // Today, worked out once when the screen opens
  const [today] = useState(() => manilaDate(new Date()));
  const day = params.get("date") ?? today;
  const [member, setMember] = useState("");
  const [staff, setStaff] = useState("");
  // Bumped after each change, so the day loads again with what the server now holds
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    records: CorrectionsDay | null;
    error: string | null;
  } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const key = `${day} ${String(version)}`;
  const current = loaded?.key === key ? loaded : null;

  useEffect(() => {
    // The date box is empty while someone is typing a date into it
    if (day === "") {
      return;
    }
    let ignore = false;
    api<CorrectionsDay>(`/corrections?date=${day}`, { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setLoaded({ key, records: answer, error: null });
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setLoaded({ key, records: null, error: errorMessage(failure) });
        }
      });
    return () => {
      ignore = true;
    };
  }, [day, key]);

  const groups = current?.records == null ? [] : groupsOf(current.records);
  const staffNames = [
    ...new Set(groups.flatMap((group) => group.rows.map((row) => row.enteredByName))),
  ].filter((name) => name !== null);
  const wanted = member.trim().toLocaleLowerCase();
  const shown = (row: Row) =>
    (wanted === "" || (row.memberName?.toLocaleLowerCase().includes(wanted) ?? false)) &&
    (staff === "" || row.enteredByName === staff);

  return (
    <section className="corrections" aria-label="Corrections">
      <h1>Corrections{day !== "" && `, ${longDate(day)}`}</h1>
      <p>
        Void a record entered by mistake, or fix how a payment was made. Nothing is deleted: each
        change keeps who made it, when, and why, and that day's report shows it.
      </p>
      <TextField
        label="Day"
        type="date"
        value={day}
        onChange={(event) => {
          setParams({ date: event.target.value });
        }}
      />
      <TextField
        label="Member name"
        autoComplete="off"
        value={member}
        onChange={(event) => {
          setMember(event.target.value);
        }}
      />
      <label>
        Entered by
        <select
          value={staff}
          onChange={(event) => {
            setStaff(event.target.value);
          }}
        >
          <option value="">Anyone</option>
          {staffNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {done !== null && <p role="status">{done}</p>}
      {current?.error != null && <p role="alert">{current.error}</p>}
      {current === null && day !== "" && <p>Loading…</p>}
      <div className="sections">
        {groups.map((group) => (
          <details key={group.title} open>
            <summary>{group.title}</summary>
            <Rows empty={`No ${group.title.toLowerCase()} on this day.`}>
              {group.rows.filter(shown).map((row) => (
                <li key={`${row.records}-${String(row.id)}`}>
                  <RecordRow
                    row={row}
                    onChanged={(sentence) => {
                      setDone(sentence);
                      setVersion((before) => before + 1);
                    }}
                  />
                </li>
              ))}
            </Rows>
          </details>
        ))}
      </div>
    </section>
  );
}

/** A list, or a sentence when it is empty. */
function Rows({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length === 0 ? <p>{empty}</p> : <ul>{children}</ul>;
}

/** One record, with its Void and, for a payment, its correction form. */
function RecordRow({ row, onChanged }: { row: Row; onChanged: (sentence: string) => void }) {
  const [open, setOpen] = useState<"void" | "correct" | null>(null);
  if (row.voided) {
    return <>{row.text} (voided)</>;
  }
  return (
    <>
      {row.text}{" "}
      <button
        type="button"
        aria-expanded={open === "void"}
        onClick={() => {
          setOpen(open === "void" ? null : "void");
        }}
      >
        Void
      </button>
      {row.paid !== undefined && (
        <button
          type="button"
          aria-expanded={open === "correct"}
          onClick={() => {
            setOpen(open === "correct" ? null : "correct");
          }}
        >
          Change how it was paid
        </button>
      )}
      {open === "void" && <VoidForm row={row} onChanged={onChanged} />}
      {open === "correct" && row.paid !== undefined && (
        <CorrectPaymentForm row={row} paid={row.paid} onChanged={onChanged} />
      )}
    </>
  );
}

// The server's answers both forms expect
const WORDS = {
  already_voided: "That record was already voided. The list now shows it.",
  reference_on_file:
    "That reference number is already on file. Check the receipt, or void the earlier payment first.",
};

/** Sends one form, showing the server's field errors on their boxes, and reports what changed. */
function useSend(onChanged: (sentence: string) => void) {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(path: string, method: "POST" | "PATCH", body: unknown, sentence: string) {
    setError(null);
    setBusy(true);
    try {
      await api(path, { method, body, userStarted: true });
      onChanged(sentence);
    } catch (failure) {
      setFieldErrors(
        failure instanceof ApiError && failure.code === "invalid_request"
          ? (failure.details as { fields: FieldErrors }).fields
          : {},
      );
      setError(errorMessage(failure, WORDS));
      if (failure instanceof ApiError && failure.code === "already_voided") {
        onChanged(WORDS.already_voided);
      }
    } finally {
      setBusy(false);
    }
  }
  return { fieldErrors, setFieldErrors, error, busy, send };
}

function VoidForm({ row, onChanged }: { row: Row; onChanged: (sentence: string) => void }) {
  const [reason, setReason] = useState("");
  const { fieldErrors, setFieldErrors, error, busy, send } = useSend(onChanged);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = voidSchema.safeParse({ reason });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    void send(
      `/corrections/${row.records}/${String(row.id)}/void`,
      "POST",
      parsed.data,
      `Voided: ${row.text}.`,
    );
  }

  return (
    <form aria-label="Void this record" onSubmit={submit}>
      {error !== null && <p role="alert">{error}</p>}
      <TextField
        label="Why void it"
        autoComplete="off"
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
        }}
        errors={fieldErrors.reason}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Voiding…" : "Void record"}
      </button>
    </form>
  );
}

function CorrectPaymentForm({
  row,
  paid,
  onChanged,
}: {
  row: Row;
  paid: Paid;
  onChanged: (sentence: string) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>(paid.method);
  const [referenceNumber, setReferenceNumber] = useState(paid.referenceNumber ?? "");
  const [reason, setReason] = useState("");
  const { fieldErrors, setFieldErrors, error, busy, send } = useSend(onChanged);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = correctPaymentSchema.safeParse({
      method,
      // The box is hidden for cash, which has no reference
      referenceNumber: method === "cash" ? null : referenceNumber,
      reason,
    });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    void send(
      `/corrections/payments/${String(row.id)}`,
      "PATCH",
      parsed.data,
      `Corrected: payment ${String(row.id)} is now ${paidHow(parsed.data)}.`,
    );
  }

  return (
    <form aria-label="Change how it was paid" onSubmit={submit}>
      {error !== null && <p role="alert">{error}</p>}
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
          autoComplete="off"
          value={referenceNumber}
          onChange={(event) => {
            setReferenceNumber(event.target.value);
          }}
          errors={fieldErrors.referenceNumber}
        />
      )}
      <TextField
        label="Why change it"
        autoComplete="off"
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
        }}
        errors={fieldErrors.reason}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save correction"}
      </button>
    </form>
  );
}
