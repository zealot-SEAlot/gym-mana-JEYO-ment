// The owner's plans and the walk-in day-pass price (R6, R7, R60, U7). A change affects only later
// renewals, because each renewal keeps its own copy of the plan (R7). Plans are retired, never
// deleted (R60). The server refuses all of this from staff anyway (R4).
import { dayPassPriceSchema, editPlanSchema, formatCentavos, planSchema } from "@jeyos/shared";
import type { PlanLengthUnit } from "@jeyos/shared";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api, ApiError } from "../api.ts";
import { planLabel } from "../desk/RenewPage.tsx";
import { errorMessage, fieldErrorsOf, pesosText, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

interface Plan {
  id: number;
  name: string;
  priceCentavos: number;
  length: number;
  lengthUnit: PlanLengthUnit;
  retired: boolean;
}

// The words each screen shows for the server's answers
const PLAN_WORDS = { name_taken: "An active plan already has that name." };

export function PlansPage() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Which plan's edit form is open, if any
  const [editing, setEditing] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setPlans(await api<Plan[]>("/plans", { userStarted: true }));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <h1>Plans and prices</h1>
      <p>A change applies to later renewals only. Members keep the dates they paid for.</p>
      {error !== null && <p role="alert">{error}</p>}
      {plans !== null && plans.length === 0 && <p>No plans yet.</p>}
      <ul className="plan-list">
        {plans?.map((plan) => (
          <li key={plan.id}>
            {planLabel(plan)}
            {plan.retired && " · Retired"}{" "}
            {editing === plan.id ? (
              <PlanForm
                plan={plan}
                onSaved={() => {
                  setEditing(null);
                  void load();
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditing(plan.id);
                }}
              >
                Edit {plan.name}
              </button>
            )}
          </li>
        ))}
      </ul>
      <h2>Add a plan</h2>
      <PlanForm
        onSaved={() => {
          void load();
        }}
      />
      <DayPassPrice />
    </>
  );
}

/** Adds a plan, or edits the one given, with its retired box. */
function PlanForm({ plan, onSaved }: { plan?: Plan; onSaved: () => void }) {
  const [name, setName] = useState(plan?.name ?? "");
  const [price, setPrice] = useState(() =>
    plan === undefined ? "" : pesosText(plan.priceCentavos),
  );
  const [length, setLength] = useState(plan === undefined ? "1" : String(plan.length));
  const [lengthUnit, setLengthUnit] = useState<PlanLengthUnit>(plan?.lengthUnit ?? "month");
  const [retired, setRetired] = useState(plan?.retired ?? false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSaved(null);
    // An empty number box gives NaN, which the schema names as not a whole number
    const form = { name, price, length: length === "" ? Number.NaN : Number(length), lengthUnit };
    const parsed =
      plan === undefined
        ? planSchema.safeParse(form)
        : editPlanSchema.safeParse({ ...form, retired });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api(plan === undefined ? "/plans" : `/plans/${String(plan.id)}`, {
        method: plan === undefined ? "POST" : "PATCH",
        body: parsed.data,
        userStarted: true,
      });
      if (plan === undefined) {
        setName("");
        setPrice("");
        setLength("1");
        setSaved(`Added ${parsed.data.name}.`);
      }
      onSaved();
    } catch (failure) {
      setFieldErrors(
        failure instanceof ApiError && failure.code === "invalid_request"
          ? (failure.details as { fields: FieldErrors }).fields
          : {},
      );
      setFormError(errorMessage(failure, PLAN_WORDS));
    } finally {
      setBusy(false);
    }
  }

  const action = plan === undefined ? "Add plan" : `Save ${plan.name}`;
  return (
    <form
      aria-label={plan === undefined ? "Add a plan" : `Edit ${plan.name}`}
      onSubmit={(event) => {
        void save(event);
      }}
    >
      {formError !== null && <p role="alert">{formError}</p>}
      {saved !== null && <p role="status">{saved}</p>}
      <TextField
        label="Plan name"
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        errors={fieldErrors.name}
      />
      <TextField
        label="Price in pesos"
        inputMode="decimal"
        autoComplete="off"
        placeholder="800"
        value={price}
        onChange={(event) => {
          setPrice(event.target.value);
        }}
        errors={fieldErrors.price}
      />
      <TextField
        label="Length"
        type="number"
        min={1}
        value={length}
        onChange={(event) => {
          setLength(event.target.value);
        }}
        errors={fieldErrors.length}
      />
      <label>
        Counted in
        <select
          value={lengthUnit}
          onChange={(event) => {
            setLengthUnit(event.target.value as PlanLengthUnit);
          }}
        >
          <option value="month">Months</option>
          <option value="day">Days</option>
        </select>
      </label>
      {plan !== undefined && (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={retired}
            onChange={(event) => {
              setRetired(event.target.checked);
            }}
          />
          <span>Retired: no longer offered for renewals</span>
        </label>
      )}
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : action}
      </button>
    </form>
  );
}

/** The walk-in day-pass price (R6, KTD18). */
function DayPassPrice() {
  const [current, setCurrent] = useState<number | null>(null);
  const [price, setPrice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    api<{ priceCentavos: number }>("/plans/day-pass-price", { userStarted: true })
      .then(({ priceCentavos }) => {
        if (!ignore) {
          setCurrent(priceCentavos);
          setPrice(pesosText(priceCentavos));
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setMessage({ error: true, text: errorMessage(failure) });
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const parsed = dayPassPriceSchema.safeParse({ price });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const { priceCentavos } = await api<{ priceCentavos: number }>("/plans/day-pass-price", {
        method: "PATCH",
        body: parsed.data,
        userStarted: true,
      });
      setCurrent(priceCentavos);
      setMessage({
        error: false,
        text: `The day pass now costs ${formatCentavos(priceCentavos)}.`,
      });
    } catch (failure) {
      setMessage({ error: true, text: errorMessage(failure) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label="Day-pass price"
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h2>Walk-in day pass</h2>
      {current !== null && <p>Now {formatCentavos(current)}.</p>}
      {message !== null && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
      <TextField
        label="Day-pass price in pesos"
        inputMode="decimal"
        autoComplete="off"
        value={price}
        onChange={(event) => {
          setPrice(event.target.value);
        }}
        errors={fieldErrors.price}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save day-pass price"}
      </button>
    </form>
  );
}
