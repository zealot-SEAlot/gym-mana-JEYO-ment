// The daily report (R21, R28, R61, F5, U11): the owner counts the cash drawer against the cash
// total, matches each GCash and Maya payment against the e-wallet history, and checks walk-ins,
// visits, and low stock. Staff see it too, to track walk-in payments (R21). The server works it
// out from the records each time, so an old day shows what it holds now, with a mark when it
// changed after closing. Each part sits in a <details>, side by side on wide screens and stacked
// on phones (KTD20); printing shows only the report, every part open.
import { formatCentavos, manilaDate } from "@jeyos/shared";
import type { PaymentMethod, RejectionReason } from "@jeyos/shared";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { api } from "../api.ts";
import { useSignedIn } from "../auth/signed-in.ts";
import { errorMessage, gymTime, longDate, METHOD_WORDS, TextField } from "../forms.tsx";
import { REASON_WORDS } from "./DoorFeed.tsx";
import { stockText } from "./SalePage.tsx";

type EntryMode = "normal" | "after_outage";

interface AuditRow {
  id: number;
  tableName: string;
  rowId: number | null;
  action: string;
  accountName: string;
  actedAt: string;
  reason: string | null;
}

interface PaidRow {
  amountCentavos: number;
  method: PaymentMethod;
  referenceNumber: string | null;
  occurredAt: string;
  entryMode: EntryMode;
  enteredByName: string;
}

/** GET /api/reports/daily?date=, as the server sends it. Names are null for an erased member. */
export interface DailyReport {
  manilaDate: string;
  closingTime: string;
  changedAfterClosing: boolean;
  lateChanges: AuditRow[];
  takings: { cashCentavos: number; eWalletCentavos: number; totalCentavos: number };
  income: { membershipCentavos: number; dayPassCentavos: number; salesCentavos: number };
  renewals: (PaidRow & { renewalId: number; planName: string; name: string | null })[];
  sales: { productId: number; name: string; quantity: number; totalCentavos: number }[];
  checkInCounts: {
    total: number;
    members: number;
    walkIns: number;
    atDoor: number;
    atDesk: number;
    overrides: number;
  };
  deskCheckIns: {
    checkInId: number;
    kind: "scan_using" | "override";
    memberId: number | null;
    dayPassId: number | null;
    occurredAt: string;
    entryMode: EntryMode;
    enteredByName: string | null;
    overriddenReason: RejectionReason | null;
    name: string | null;
  }[];
  walkIns: (PaidRow & {
    dayPassId: number;
    enteredDoorAt: string | null;
    readmissions: { occurredAt: string; enteredByName: string | null }[];
  })[];
  // hasReceipt: staff saved a photo of the e-wallet receipt (R64, U23)
  eWalletPayments: (PaidRow & {
    id: number;
    kind: "membership" | "day_pass" | "sale";
    hasReceipt: boolean;
  })[];
  afterOutage: {
    record: "check_in" | "renewal" | "day_pass" | "sale";
    id: number;
    occurredAt: string;
    enteredAt: string;
    enteredByName: string | null;
  }[];
  refusedBackEntries: AuditRow[];
  // Paper renewals for members who had already renewed again in the system (U13)
  possibleDoublePayments: {
    renewalId: number;
    memberId: number;
    name: string | null;
    occurredAt: string;
    laterRenewalId: number;
    laterOccurredAt: string;
  }[];
  expiringSoon: { memberId: number; expiresOn: string | null; name: string | null }[];
  lowStock: {
    productId: number;
    name: string;
    stockCount: number;
    warning: "out_of_stock" | "low_stock";
  }[];
}

// What each kind of record is called on the report
const RECORD_WORDS: Record<string, string> = {
  check_in: "Check-in",
  check_ins: "Check-in",
  renewal: "Renewal",
  renewals: "Renewal",
  day_pass: "Day pass",
  day_passes: "Day pass",
  sale: "Sale",
  sales: "Sale",
  payments: "Payment",
  carried_over_expiries: "Carried-over expiry",
  stock_movements: "Stock change",
};
const ACTION_WORDS: Record<string, string> = {
  void: "voided",
  correct: "corrected",
  back_entry: "entered after an outage",
};
const KIND_WORDS = { membership: "Renewal", day_pass: "Day pass", sale: "Sale" } as const;

const recordWord = (name: string) => RECORD_WORDS[name] ?? name;
const memberName = (name: string | null) => name ?? "Erased member";
// Why a paper record was refused, in plain words: the door's reasons plus the paper log's own
// (U13). A code with no words here is shown as it is, so nothing is hidden
const REFUSAL_WORDS: Partial<Record<string, string>> = {
  ...REASON_WORDS,
  entry_needs_owner: "Older than 24 hours, so only the owner can enter it.",
  entry_in_future: "The paper time is later than now.",
  reference_on_file: "That reference number is already on file.",
  plan_retired: "That plan is no longer offered.",
};
const outage = (mode: EntryMode) => (mode === "after_outage" ? " (entered after an outage)" : "");
const paidHow = (row: PaidRow) =>
  `${METHOD_WORDS[row.method]}${row.referenceNumber === null ? "" : ` ref ${row.referenceNumber}`}`;

/** One part of the report: open at first, and collapsible on a phone (KTD20). */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details open>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** A list, or a sentence when it is empty. */
function Rows({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length === 0 ? <p>{empty}</p> : <ul>{children}</ul>;
}

export function DailyReportPage() {
  const [day, setDay] = useState(() => manilaDate(new Date()));
  // The last answer, with the day it is for, so a new day shows "Loading…" until its own arrives
  const [loaded, setLoaded] = useState<{
    day: string;
    report: DailyReport | null;
    error: string | null;
  } | null>(null);
  const reportRef = useRef<HTMLElement>(null);
  const signedIn = useSignedIn();
  const current = loaded?.day === day ? loaded : null;
  const report = current?.report ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    // The date box is empty while someone is typing a date into it
    if (day === "") {
      return;
    }
    // An answer for a day no longer chosen is ignored
    let ignore = false;
    api<DailyReport>(`/reports/daily?date=${day}`, { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setLoaded({ day, report: answer, error: null });
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setLoaded({ day, report: null, error: errorMessage(failure) });
        }
      });
    return () => {
      ignore = true;
    };
  }, [day]);

  return (
    <section ref={reportRef} className="daily-report" aria-label="Daily report">
      <h1>Daily report{report !== null && `, ${longDate(report.manilaDate)}`}</h1>
      <div className="no-print">
        <TextField
          label="Day"
          type="date"
          value={day}
          onChange={(event) => {
            setDay(event.target.value);
          }}
        />
        <button
          type="button"
          disabled={report === null}
          onClick={() => {
            // A closed part doesn't print, so open them all first
            for (const part of reportRef.current?.querySelectorAll("details") ?? []) {
              part.open = true;
            }
            window.print();
          }}
        >
          Print report
        </button>
      </div>
      {signedIn?.role === "owner" && day !== "" && (
        // The owner fixes a mistake on this day's records from here (U12)
        <p className="no-print">
          <Link to={`/owner/corrections?date=${day}`}>Correct or void a record from this day</Link>
        </p>
      )}
      {error !== null && <p role="alert">{error}</p>}
      {report === null && error === null && <p>Loading…</p>}
      {report !== null && <Report report={report} />}
    </section>
  );
}

function Report({ report }: { report: DailyReport }) {
  const { takings, income, checkInCounts: counts } = report;
  return (
    <>
      {report.changedAfterClosing && (
        <div className="changed-after-closing">
          <p>
            <strong>Changed after closing.</strong> These were recorded after {report.closingTime}{" "}
            or on a later day, so the totals may differ from what was counted at closing (R61):
          </p>
          <ul>
            {report.lateChanges.map((change) => (
              <li key={change.id}>
                {recordWord(change.tableName)} {ACTION_WORDS[change.action] ?? change.action} by{" "}
                {change.accountName} on {longDate(manilaDate(new Date(change.actedAt)))} at{" "}
                {gymTime(change.actedAt)}
                {change.reason !== null && `: ${change.reason}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="sections">
        <Part title="Takings">
          <dl>
            <dt>Cash</dt>
            <dd>{formatCentavos(takings.cashCentavos)}</dd>
            <dt>E-wallet (GCash and Maya)</dt>
            <dd>{formatCentavos(takings.eWalletCentavos)}</dd>
            <dt>Total</dt>
            <dd>{formatCentavos(takings.totalCentavos)}</dd>
          </dl>
        </Part>
        <Part title="Income">
          <dl>
            <dt>Memberships</dt>
            <dd>{formatCentavos(income.membershipCentavos)}</dd>
            <dt>Day passes</dt>
            <dd>{formatCentavos(income.dayPassCentavos)}</dd>
            <dt>Products and shakes</dt>
            <dd>{formatCentavos(income.salesCentavos)}</dd>
          </dl>
        </Part>
        <Part title="Check-ins">
          <dl>
            <dt>All visits</dt>
            <dd>{counts.total}</dd>
            <dt>Members</dt>
            <dd>{counts.members}</dd>
            <dt>Walk-ins</dt>
            <dd>{counts.walkIns}</dd>
            <dt>At the door</dt>
            <dd>{counts.atDoor}</dd>
            <dt>By name at the desk</dt>
            <dd>{counts.atDesk}</dd>
            <dt>Let in anyway</dt>
            <dd>{counts.overrides}</dd>
          </dl>
        </Part>
        <Part title="E-wallet payments">
          <Rows empty="No e-wallet payments.">
            {report.eWalletPayments.map((payment) => (
              <li key={payment.id}>
                {gymTime(payment.occurredAt)} {KIND_WORDS[payment.kind]},{" "}
                {formatCentavos(payment.amountCentavos)}, {paidHow(payment)}, by{" "}
                {payment.enteredByName}
                {outage(payment.entryMode)}
                {payment.hasReceipt && (
                  <>
                    {" "}
                    <a
                      href={`/api/payments/${String(payment.id)}/receipt`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Receipt
                    </a>
                  </>
                )}
              </li>
            ))}
          </Rows>
        </Part>
        <Part title="Renewals">
          <Rows empty="No renewals.">
            {report.renewals.map((renewal) => (
              <li key={renewal.renewalId}>
                {gymTime(renewal.occurredAt)} {memberName(renewal.name)}, {renewal.planName},{" "}
                {formatCentavos(renewal.amountCentavos)}, {paidHow(renewal)}, by{" "}
                {renewal.enteredByName}
                {outage(renewal.entryMode)}
              </li>
            ))}
          </Rows>
        </Part>
        <Part title="Walk-ins">
          <Rows empty="No day passes sold.">
            {report.walkIns.map((pass) => (
              <li key={pass.dayPassId}>
                {gymTime(pass.occurredAt)} Day pass {pass.dayPassId},{" "}
                {formatCentavos(pass.amountCentavos)}, {paidHow(pass)}, sold by {pass.enteredByName}
                {outage(pass.entryMode)}.{" "}
                {pass.enteredDoorAt === null
                  ? "No door entry."
                  : `Went in at ${gymTime(pass.enteredDoorAt)}.`}
                {pass.readmissions.map(
                  (again) =>
                    ` Let back in at ${gymTime(again.occurredAt)} by ${again.enteredByName ?? ""}.`,
                )}
              </li>
            ))}
          </Rows>
        </Part>
        <Part title="Desk check-ins">
          <Rows empty="No desk check-ins.">
            {report.deskCheckIns.map((visit) => (
              <li key={visit.checkInId}>
                {gymTime(visit.occurredAt)}{" "}
                {visit.dayPassId === null
                  ? memberName(visit.name)
                  : `Day pass ${String(visit.dayPassId)}`}
                , by {visit.enteredByName}
                {visit.overriddenReason !== null &&
                  `, let in anyway after: ${REASON_WORDS[visit.overriddenReason]}`}
                {outage(visit.entryMode)}
              </li>
            ))}
          </Rows>
        </Part>
        <Part title="Products and shakes">
          <Rows empty="No sales.">
            {report.sales.map((product) => (
              <li key={product.productId}>
                {product.name} × {product.quantity}: {formatCentavos(product.totalCentavos)}
              </li>
            ))}
          </Rows>
        </Part>
        <Part title="Entered after an outage">
          <Rows empty="Nothing was entered after an outage.">
            {report.afterOutage.map((record) => (
              <li key={`${record.record}-${String(record.id)}`}>
                {recordWord(record.record)} at {gymTime(record.occurredAt)}, typed in by{" "}
                {record.enteredByName} on {longDate(manilaDate(new Date(record.enteredAt)))} at{" "}
                {gymTime(record.enteredAt)}
              </li>
            ))}
          </Rows>
          {report.refusedBackEntries.length > 0 && (
            <>
              <p>Refused paper records (the owner checks each one):</p>
              <ul>
                {report.refusedBackEntries.map((refused) => (
                  <li key={refused.id}>
                    {recordWord(refused.tableName)} by {refused.accountName} at{" "}
                    {gymTime(refused.actedAt)}
                    {refused.reason !== null &&
                      `. ${REFUSAL_WORDS[refused.reason] ?? refused.reason}`}
                  </li>
                ))}
              </ul>
            </>
          )}
          {report.possibleDoublePayments.length > 0 && (
            <>
              <p>Paid twice? These paper renewals came after the member had already renewed:</p>
              <ul>
                {report.possibleDoublePayments.map((pair) => (
                  <li key={pair.renewalId}>
                    {memberName(pair.name)}: paper renewal at {gymTime(pair.occurredAt)}, already
                    renewed for {longDate(manilaDate(new Date(pair.laterOccurredAt)))}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Part>
        <Part title="Expiring soon">
          <Rows empty="Nobody was expiring soon.">
            {report.expiringSoon.map((member) => (
              <li key={member.memberId}>
                {memberName(member.name)}, active through{" "}
                {member.expiresOn === null ? "" : longDate(member.expiresOn)}
              </li>
            ))}
          </Rows>
        </Part>
        <Part title="Low stock">
          <Rows empty="No item was low on stock.">
            {report.lowStock.map((item) => (
              <li key={item.productId}>
                {item.name}: {stockText(item.stockCount, item.warning)}
              </li>
            ))}
          </Rows>
        </Part>
      </div>
    </>
  );
}
