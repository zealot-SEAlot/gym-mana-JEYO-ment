// Renewing a member at the desk (R11, R27, F3, U7). Staff open it from the member list's Renew
// link (/desk/renew?member=12), pick an active plan, and say how it was paid. The price comes from
// the plan on the server, never from this screen (R4), and the answer gives the new expiry.
import { formatCentavos, PAYMENT_METHODS, renewalSchema, STATUS_WORDS } from "@jeyos/shared";
import type { MembershipStatus, PaymentMethod, PlanLengthUnit } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { api, ApiError } from "../api.ts";
import { errorMessage, fieldErrorsOf, longDate, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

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

const METHOD_WORDS: Record<PaymentMethod, string> = { cash: "Cash", gcash: "GCash", maya: "Maya" };

/** "Monthly, 1 month, ₱800.00" */
export function planLabel(plan: Pick<Plan, "name" | "length" | "lengthUnit" | "priceCentavos">) {
  const unit = plan.lengthUnit === "month" ? "month" : "day";
  return `${plan.name}, ${String(plan.length)} ${unit}${plan.length === 1 ? "" : "s"}, ${formatCentavos(plan.priceCentavos)}`;
}

export function RenewPage() {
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

  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return (
      <>
        <h1>Renew a membership</h1>
        <p>
          Pick the member from the <Link to="/desk/members">member list</Link>.
        </p>
      </>
    );
  }

  return (
    <>
      <h1>Renew a membership</h1>
      {loadError !== null && <p role="alert">{loadError}</p>}
      {member === null || plans === null ? (
        loadError === null && <p>Loading…</p>
      ) : (
        <RenewForm member={member} plans={plans} />
      )}
    </>
  );
}

function RenewForm({ member, plans }: { member: Member; plans: Plan[] }) {
  const [planId, setPlanId] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [renewedTo, setRenewedTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function renew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = renewalSchema.safeParse({
      memberId: member.id,
      planId: Number(planId),
      method,
      // The box is hidden for cash, which has no reference
      referenceNumber: method === "cash" ? null : referenceNumber,
    });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const { expiresOn } = await api<{ expiresOn: string }>("/renewals", {
        method: "POST",
        body: parsed.data,
        userStarted: true,
      });
      setRenewedTo(expiresOn);
    } catch (failure) {
      setFieldErrors(
        failure instanceof ApiError && failure.code === "invalid_request"
          ? (failure.details as { fields: FieldErrors }).fields
          : {},
      );
      setFormError(
        errorMessage(failure, {
          reference_on_file:
            "That reference number is already on file. Check the receipt, or ask the owner to void the earlier payment.",
          plan_retired: "That plan was retired. Reload the page and choose another.",
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  if (renewedTo !== null) {
    return (
      <>
        <p role="status">
          Renewed. {member.name} is active through {longDate(renewedTo)}.
        </p>
        <p>
          <Link to="/desk/members">Back to the member list</Link>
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
        {busy ? "Renewing…" : "Renew"}
      </button>
    </form>
  );
}
