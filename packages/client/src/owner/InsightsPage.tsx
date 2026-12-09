// The owner's insights (R29 to R33, KTD12, U15): which members may not renew, judged by a drop in
// their visits, and which shelf items will run out soon, judged by their recent sales. Fixed rules
// the owner can check, not a trained model, so each insight says what it noticed, the numbers
// behind it, and what the owner could do. Each verdict is a heading in words, never a color alone.
// The owner tunes the rules' numbers at the bottom (KTD18).
import { insightSettingsSchema } from "@jeyos/shared";
import type { InsightSettings } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router";

import { api, ApiError } from "../api.ts";
import { errorMessage, fieldErrorsOf, longDate, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

interface MemberInsight {
  memberId: number;
  name: string;
  expiresOn: string;
  daysLeft: number;
}

// A member the rule could check, and one with too few weeks of visits yet (R32)
type CheckedMember = MemberInsight & {
  verdict: "at_risk" | "steady";
  recentVisits: number;
  recentDays: number;
  usualVisits: number;
  usualDays: number;
};
type NewMember = MemberInsight & { verdict: "more_data"; firstVisitOn: string | null };

/** GET /api/insights, as the server sends it. */
export interface Insights {
  demo: boolean;
  today: string;
  rules: InsightSettings;
  members: (CheckedMember | NewMember)[];
  products: ({ productId: number; name: string; stockCount: number } & (
    | { verdict: "more_data"; trackedSince: string | null }
    | { verdict: "not_selling"; recentDays: number }
    | {
        verdict: "restock" | "enough";
        soldRecently: number;
        recentDays: number;
        daysLeft: number;
        runsOutOn: string;
      }
  ))[];
}

type ProductRow = Insights["products"][number];

/** "1 visit", "3 visits". */
function count(n: number, word: string): string {
  return `${String(n)} ${word}${n === 1 ? "" : "s"}`;
}

/** How many per week or day, to one decimal place at most: 1.5, 3, 0.3. */
function rate(things: number, days: number, per: number): string {
  return String(Number(((things * per) / days).toFixed(1)));
}

function endsIn(daysLeft: number): string {
  return daysLeft === 0 ? "today" : `in ${count(daysLeft, "day")}`;
}

function AtRisk({ row, rules }: { row: CheckedMember; rules: InsightSettings }) {
  const share =
    rules.dropPercent === 50 ? "less than half" : `less than ${String(rules.dropPercent)}% of`;
  return (
    <li>
      <h4>
        <Link to={`/desk/members/${String(row.memberId)}`}>{row.name}</Link>
      </h4>
      <p>
        <strong>What we noticed:</strong> {count(row.recentVisits, "visit")} in the last{" "}
        {String(row.recentDays)} days, about {rate(row.recentVisits, row.recentDays, 7)} a week.
        Before that, {count(row.usualVisits, "visit")} in {String(row.usualDays)} days, about{" "}
        {rate(row.usualVisits, row.usualDays, 7)} a week. That is {share} their usual visits.
      </p>
      <p>
        <strong>Membership ends:</strong> {longDate(row.expiresOn)}, {endsIn(row.daysLeft)}.
      </p>
      <p>
        <strong>What you could do:</strong> Contact {row.name} before then, ask how they are, and
        remind them to renew. Their phone number is on their page.
      </p>
    </li>
  );
}

function MembersSection({ insights }: { insights: Insights }) {
  const { members, rules } = insights;
  const atRisk = members.filter((row): row is CheckedMember => row.verdict === "at_risk");
  const steady = members.filter((row) => row.verdict === "steady");
  const moreData = members.filter((row): row is NewMember => row.verdict === "more_data");
  const window = `the next ${String(rules.expiresWithinDays)} days`;
  return (
    <section aria-labelledby="insights-members">
      <h2 id="insights-members">Members who may not renew</h2>
      <p>
        Members whose membership ends in {window}, checked for a drop in visits: their visits a week
        over the last {String(rules.recentDays)} days, against the {String(rules.usualWeeks)} weeks
        before that.
      </p>
      <h3>May not renew</h3>
      {atRisk.length === 0 ? (
        <p>No member whose membership ends in {window} has dropped their visits.</p>
      ) : (
        <ul className="insight-list">
          {atRisk.map((row) => (
            <AtRisk key={row.memberId} row={row} rules={rules} />
          ))}
        </ul>
      )}
      {moreData.length > 0 && (
        <>
          <h3>Not enough visits yet to check</h3>
          <p>
            Each needs {count(rules.historyWeeks, "week")} of visits before the rule can tell a drop
            from a new routine. Check back later, or ask them yourself.
          </p>
          <ul>
            {moreData.map((row) => (
              <li key={row.memberId}>
                <Link to={`/desk/members/${String(row.memberId)}`}>{row.name}</Link>:{" "}
                {row.firstVisitOn === null
                  ? "no visits recorded yet"
                  : `first visit ${longDate(row.firstVisitOn)}`}
                . Membership ends {longDate(row.expiresOn)}, {endsIn(row.daysLeft)}.
              </li>
            ))}
          </ul>
        </>
      )}
      {steady.length > 0 && (
        <p>
          {count(steady.length, "other member")} whose membership ends in {window}{" "}
          {steady.length === 1 ? "is" : "are"} visiting about as usual.
        </p>
      )}
    </section>
  );
}

function ProductLine({ row }: { row: ProductRow }) {
  switch (row.verdict) {
    case "restock":
      return (
        <li>
          <h4>{row.name}</h4>
          <p>
            <strong>What we noticed:</strong> {String(row.soldRecently)} sold in the last{" "}
            {String(row.recentDays)} days, about {rate(row.soldRecently, row.recentDays, 1)} a day.{" "}
            {row.stockCount <= 0
              ? "None are left on the shelf."
              : `${String(row.stockCount)} left, so at that rate it runs out ${
                  // Rounded down, so the owner is never told a day too late
                  Math.floor(row.daysLeft) === 0
                    ? "within a day"
                    : `in about ${count(Math.floor(row.daysLeft), "day")}`
                }, around ${longDate(row.runsOutOn)}.`}
          </p>
          <p>
            <strong>What you could do:</strong> Restock it now.
          </p>
        </li>
      );
    case "enough":
      return (
        <li>
          {row.name}: {String(row.stockCount)} left, selling about{" "}
          {rate(row.soldRecently, row.recentDays, 1)} a day, so about{" "}
          {count(Math.floor(row.daysLeft), "day")}, until around {longDate(row.runsOutOn)}.
        </li>
      );
    case "not_selling":
      return (
        <li>
          {row.name}: {String(row.stockCount)} left, none sold in the last {String(row.recentDays)}{" "}
          days, so no run-out day to predict.
        </li>
      );
    case "more_data":
      return (
        <li>
          {row.name}: {String(row.stockCount)} left,{" "}
          {row.trackedSince === null
            ? "never stocked yet"
            : `first stocked ${longDate(row.trackedSince)}`}
          , so its sales rate isn't known yet.
        </li>
      );
  }
}

function ProductsSection({ insights }: { insights: Insights }) {
  const { products, rules } = insights;
  const restock = products.filter((row) => row.verdict === "restock");
  const others = products.filter((row) => row.verdict !== "restock");
  return (
    <section aria-labelledby="insights-products">
      <h2 id="insights-products">Shelf items that may run out</h2>
      <p>
        Days of stock left are the stock count divided by the average sold a day over the last{" "}
        {String(rules.recentDays)} days. An item is flagged when it will last{" "}
        {count(rules.reorderDays, "day")} or fewer: about how long a restock takes. Each needs{" "}
        {String(rules.recentDays)} days of sales history first.
      </p>
      <h3>Restock soon</h3>
      {restock.length === 0 ? (
        <p>No shelf item will run out in the next {count(rules.reorderDays, "day")}.</p>
      ) : (
        <ul className="insight-list">
          {restock.map((row) => (
            <ProductLine key={row.productId} row={row} />
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <>
          <h3>Other shelf items</h3>
          <ul>
            {others.map((row) => (
              <ProductLine key={row.productId} row={row} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// Each number's box, in the form's order, with what it means in the owner's words
const RULE_FIELDS: { name: keyof InsightSettings; label: string }[] = [
  { name: "recentDays", label: "Recent days to look at, for visits and sales" },
  { name: "usualWeeks", label: "Weeks before those that count as a member's usual visits" },
  { name: "dropPercent", label: "Flag a member below this percent of their usual visits" },
  { name: "expiresWithinDays", label: "Check members whose membership ends within this many days" },
  { name: "historyWeeks", label: "Weeks of visits a member needs before being checked" },
  { name: "reorderDays", label: "Flag a shelf item that will last this many days or fewer" },
];

function RulesForm({ rules, onSaved }: { rules: InsightSettings; onSaved: () => void }) {
  const [typed, setTyped] = useState(() =>
    Object.fromEntries(RULE_FIELDS.map(({ name }) => [name, String(rules[name])])),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    // A blank box is no number, which the schema refuses with "Enter a whole number"
    const parsed = insightSettingsSchema.safeParse(
      Object.fromEntries(
        Object.entries(typed).map(([name, text]) => [
          name,
          text.trim() === "" ? Number.NaN : Number(text),
        ]),
      ),
    );
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api("/insights/rules", { method: "PATCH", body: parsed.data, userStarted: true });
      onSaved();
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "invalid_request") {
        setFieldErrors((failure.details as { fields: FieldErrors }).fields);
      }
      setError(errorMessage(failure, { invalid_request: "Check the numbers below." }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="insights-rules">
      <h2 id="insights-rules">The numbers the rules use</h2>
      <p>
        Change these once the gym has a few months of records, if the flags come too often or too
        late.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      <form
        onSubmit={(event) => {
          void save(event);
        }}
      >
        {RULE_FIELDS.map(({ name, label }) => (
          <TextField
            key={name}
            label={label}
            type="number"
            inputMode="numeric"
            value={typed[name]}
            onChange={(event) => {
              setTyped({ ...typed, [name]: event.target.value });
            }}
            errors={fieldErrors[name]}
          />
        ))}
        <button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save the numbers"}
        </button>
      </form>
    </section>
  );
}

export function InsightsPage() {
  const [insights, setInsights] = useState<Insights | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Changes after the owner saves new numbers, so the insights are worked out again with them
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false;
    api<Insights>("/insights", { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setInsights(answer);
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setError(errorMessage(failure));
        }
      });
    return () => {
      ignore = true;
    };
  }, [version]);

  return (
    <>
      <h1>Insights</h1>
      <p>
        Fixed rules worked out on the gym PC from the visits and sales on record, without the
        internet. They don't guess: each one says what it noticed and the numbers behind it, so you
        can check it yourself. Voided visits and sales don't count.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      {saved && <p role="status">Numbers saved. The insights below use them.</p>}
      {insights === null ? (
        error === null && <p>Loading…</p>
      ) : (
        <>
          {insights.demo && (
            <p>
              <strong>These come from sample history, not the gym's records.</strong>
            </p>
          )}
          <MembersSection insights={insights} />
          <ProductsSection insights={insights} />
          <RulesForm
            // A fresh form after a save, holding the numbers the server now uses
            key={version}
            rules={insights.rules}
            onSaved={() => {
              setSaved(true);
              setVersion(version + 1);
            }}
          />
        </>
      )}
    </>
  );
}
