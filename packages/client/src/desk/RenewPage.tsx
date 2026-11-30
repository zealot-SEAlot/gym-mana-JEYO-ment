// Renewing a member at the desk (R11, R27, F3, U7). Staff open it from the member list's Renew
// link (/desk/renew?member=12), pick an active plan, and say how it was paid. The price comes from
// the plan on the server, never from this screen (R4), and the answer gives the new expiry.
// With afterOutage, it types in a renewal from the power cut's paper log at the paper's time, and
// shows the expiry before and after first, warning when the member has paid again since (U13).
import {
  formatCentavos,
  PAYMENT_METHODS,
  paperRenewalSchema,
  renewalSchema,
  STATUS_WORDS,
} from "@jeyos/shared";
import type { MembershipStatus, PaymentMethod, PlanLengthUnit } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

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

// What POST /api/outage/renewals/preview answers: the paper renewal's effect before it is saved
interface Preview {
  expiresBefore: string | null;
  expiresAfter: string | null;
  // The member already paid in the system for a later time: maybe a double payment
  paidSince: boolean;
}

interface Member {
  id: number;
  name: string;
  expiresOn: string | null;
  status: MembershipStatus;
}

interface Plan {
  id: number;
  name: string;
  priceCentavos: number;
  length: number;
  lengthUnit: PlanLengthUnit;
  retired: boolean;
}

/** "Monthly, 1 month, ₱800.00" */
export function planLabel(plan: Pick<Plan, "name" | "length" | "lengthUnit" | "priceCentavos">) {
  const unit = plan.lengthUnit === "month" ? "month" : "day";
  return `${plan.name}, ${String(plan.length)} ${unit}${plan.length === 1 ? "" : "s"}, ${formatCentavos(plan.priceCentavos)}`;
}

export function RenewPage({ afterOutage = false }: { afterOutage?: boolean }) {
  const [params] = useSearchParams();
  const memberId = Number(params.get("member"));
  const [member, setMember] = useState<Member | null>(null);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isSafeInteger(memberId) || memberId <= 0) {
      return;
    }
    let ignore = false;
    Promise.all([
      api<Member>(`/members/${String(memberId)}`, { userStarted: true }),
      api<Plan[]>("/plans", { userStarted: true }),
    ])
      .then(([found, all]) => {
        if (!ignore) {
          setMember(found);
          // A retired plan is never offered for a new renewal (R60)
          setPlans(all.filter((plan) => !plan.retired));
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setLoadError(errorMessage(failure, { member_not_found: "That member doesn't exist." }));
        }
      });
    return () => {
      ignore = true;
    };
  }, [memberId]);

  const heading = afterOutage ? <h2>A renewal</h2> : <h1>Renew a membership</h1>;

  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return (
      <>
        {heading}
        {afterOutage ? (
          <p>
            Find the member under <Link to="/desk/paper-log">a member's visit or renewal</Link>,
            then press Renew.
          </p>
        ) : (
          <p>
            Pick the member from the <Link to="/desk/members">member list</Link>.
          </p>
        )}
      </>
    );
  }

  return (
    <>
      {heading}
      {loadError !== null && <p role="alert">{loadError}</p>}
      {member === null || plans === null ? (
        loadError === null && <p>Loading…</p>
      ) : (
        <RenewForm member={member} plans={plans} afterOutage={afterOutage} />
      )}
    </>
  );
}

function RenewForm({
  member,
  plans,
  afterOutage,
}: {
  member: Member;
  plans: Plan[];
  afterOutage: boolean;
}) {
  const [planId, setPlanId] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [renewedTo, setRenewedTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // After a power cut: the paper log's time, and what saving would do, shown before saving
  const [paperTime, setPaperTime] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);

  // The form submits; the preview's "Save paper renewal" button calls this with no event
  async function renew(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setFormError(null);
    const form = {
      memberId: member.id,
      planId: Number(planId),
      method,
      // The box is hidden for cash, which has no reference
      referenceNumber: method === "cash" ? null : referenceNumber,
    };
    const parsed = afterOutage
      ? paperRenewalSchema.safeParse({ ...form, occurredAt: paperTime })
      : renewalSchema.safeParse(form);
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      // A paper renewal shows the expiry before and after first (U13 plan step 4)
      if (afterOutage && preview === null) {
        setPreview(
          await api<Preview>("/outage/renewals/preview", {
            method: "POST",
            body: parsed.data,
            userStarted: true,
          }),
        );
        return;
      }
      const { expiresOn } = await api<{ expiresOn: string }>(
        afterOutage ? "/outage/renewals" : "/renewals",
        { method: "POST", body: parsed.data, userStarted: true },
      );
      setPreview(null);
      setRenewedTo(expiresOn);
    } catch (failure) {
      setPreview(null);
      setFieldErrors(
        failure instanceof ApiError && failure.code === "invalid_request"
          ? (failure.details as { fields: FieldErrors }).fields
          : {},
      );
      setFormError(
        errorMessage(failure, {
          ...(afterOutage ? BACK_ENTRY_WORDS : {}),
          reference_on_file:
            "That reference number is already on file. Check the receipt, or ask the owner to void the earlier payment.",
          plan_retired: "That plan was retired. Reload the page and choose another.",
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  if (preview !== null) {
    const day = (date: string | null) => (date === null ? "none" : longDate(date));
    return (
      <section aria-label="Before you save">
        <p>
          <strong>{member.name}</strong>: expiry now {day(preview.expiresBefore)}, after this paper
          renewal {day(preview.expiresAfter)}.
        </p>
        {preview.paidSince && (
          <p role="alert">
            {member.name} already paid in the system for a later time, so this may be a double
            payment. Check the paper log and the receipts. If you save it, the daily report flags it
            for the owner.
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void renew();
          }}
        >
          {busy ? "Saving…" : "Save paper renewal"}
        </button>
        <button
          type="button"
          onClick={() => {
            setPreview(null);
          }}
        >
          Change
        </button>
      </section>
    );
  }

  if (renewedTo !== null) {
    return (
      <>
        <p role="status">
          Renewed. {member.name} is active through {longDate(renewedTo)}.
        </p>
        <p>
          {afterOutage ? (
            <Link to="/desk/paper-log">Next line of the paper log</Link>
          ) : (
            <Link to="/desk/members">Back to the member list</Link>
          )}
        </p>
      </>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        void renew(event);
      }}
    >
      <p>
        <strong>{member.name}</strong> · {STATUS_WORDS[member.status]}
        {member.expiresOn !== null && `, expiry ${longDate(member.expiresOn)}`}
      </p>
      {formError !== null && <p role="alert">{formError}</p>}
      {afterOutage && (
        <PaperTimeField value={paperTime} onChange={setPaperTime} errors={fieldErrors.occurredAt} />
      )}
      {plans.length === 0 ? (
        <p>There are no plans yet. The owner adds them on the Plans screen.</p>
      ) : (
        <label>
          Plan
          <select
            value={planId}
            aria-invalid={fieldErrors.planId !== undefined}
            onChange={(event) => {
              setPlanId(event.target.value);
            }}
          >
            <option value="">Choose a plan</option>
            {plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {planLabel(plan)}
              </option>
            ))}
          </select>
        </label>
      )}
      {fieldErrors.planId !== undefined && (
        <p className="field-error">{fieldErrors.planId.join(" ")}</p>
      )}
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
      <button type="submit" disabled={busy || plans.length === 0}>
        {busy ? "Renewing…" : afterOutage ? "Check the new expiry" : "Renew"}
      </button>
    </form>
  );
}
