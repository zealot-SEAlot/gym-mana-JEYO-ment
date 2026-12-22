// The start screen after sign-in: the desk's usual jobs one tap away, today's visits as a loaded
// barbell, and what needs someone's attention. It reads the same report as the Daily report screen,
// so the numbers always agree. No money here: customers can see the desk's screen.
import { manilaDate } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { api } from "../api.ts";
import { errorMessage } from "../forms.tsx";
import type { DailyReport } from "./DailyReportPage.tsx";
import { platesFor } from "./plates.ts";
import { stockText } from "./SalePage.tsx";

const JOBS = [
  { to: "/desk/check-in", label: "Check in by name" },
  { to: "/desk/renew", label: "Renew a member" },
  { to: "/desk/sell", label: "Sell items" },
  { to: "/desk/day-pass", label: "Sell a day pass" },
  { to: "/desk/register", label: "Register a member" },
] as const;

export function TodayPage({ name }: { name: string }) {
  const [report, setReport] = useState<DailyReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    api<DailyReport>(`/reports/daily?date=${manilaDate(new Date())}`, { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setReport(answer);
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
  }, []);

  return (
    <>
      <h1>Welcome, {name}</h1>
      <ul className="jobs" aria-label="Usual jobs">
        {JOBS.map(({ to, label }) => (
          <li key={to}>
            <Link to={to}>{label}</Link>
          </li>
        ))}
      </ul>
      {error !== null && <p role="alert">{error}</p>}
      {report !== null && <Today report={report} />}
    </>
  );
}

function Today({ report }: { report: DailyReport }) {
  const visits = report.checkInCounts.total;
  return (
    <>
      <section className="visits" aria-labelledby="visits-today">
        <h2 id="visits-today">
          <strong>{visits}</strong> {visits === 1 ? "visit" : "visits"} today
        </h2>
        <Barbell visits={visits} />
      </section>
      <div className="sections">
        <Attention title="Expiring soon" empty="Nobody's membership ends in the next 7 days.">
          {report.expiringSoon.map((member) => (
            <li key={member.memberId}>
              <Link to={`/desk/members/${String(member.memberId)}`}>
                {member.name ?? "Erased member"}
              </Link>
            </li>
          ))}
        </Attention>
        <Attention title="Low stock" empty="Every shelf item has enough stock.">
          {report.lowStock.map((item) => (
            <li key={item.productId}>
              {item.name}: {stockText(item.stockCount, item.warning)}
            </li>
          ))}
        </Attention>
      </div>
    </>
  );
}

function Attention({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode[];
}) {
  return (
    <section>
      <h2>{title}</h2>
      {children.length === 0 ? <p>{empty}</p> : <ul>{children}</ul>}
    </section>
  );
}

/** One side of a bar, loaded with plates that add up to today's visits. The heading says it too. */
function Barbell({ visits }: { visits: number }) {
  return (
    <div className="barbell" aria-hidden="true">
      {platesFor(visits).map((plate, position) => (
        // Plates never move or change once loaded, so their place on the bar names them
        // eslint-disable-next-line @eslint-react/no-array-index-key
        <span key={position} className={`plate plate-${String(plate)}`}>
          {plate}
        </span>
      ))}
    </div>
  );
}
