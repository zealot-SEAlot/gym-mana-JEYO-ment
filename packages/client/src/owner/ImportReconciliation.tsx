// The owner's go-live import check (U21, R44, Risks: wrong carried-over dates at import). The
// owner counted the logbook and wall list on paper before install, split into still active and
// already expired on go-live day. This screen splits the typed-in dates the same way, shows any
// difference, picks 10 entries to compare with the paper line by line, and prints for signing.
import { manilaDate } from "@jeyos/shared";
import { useEffect, useState } from "react";

import { api } from "../api.ts";
import { errorMessage, longDate, TextField } from "../forms.tsx";

// The answer to GET /api/members/import-reconciliation?date=
interface Reconciliation {
  goLiveDay: string;
  stillActive: number;
  alreadyExpired: number;
  entries: { id: number; name: string; expiresOn: string }[];
}

// The plan's verification: 10 random entries must match the paper exactly
const SAMPLE_SIZE = 10;

function sampleOf<T>(items: readonly T[]): T[] {
  // Fisher-Yates shuffle, then the first 10
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled.slice(0, SAMPLE_SIZE);
}

// A paper total as typed, or null while the box is empty
function countOf(typed: string): number | null {
  return typed === "" ? null : Number(typed);
}

export function ImportReconciliation() {
  const [day, setDay] = useState(() => manilaDate(new Date()));
  const [check, setCheck] = useState<Reconciliation | null>(null);
  const [sample, setSample] = useState<Reconciliation["entries"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [paperActive, setPaperActive] = useState("");
  const [paperExpired, setPaperExpired] = useState("");

  useEffect(() => {
    // The date box is empty while someone is typing a date into it
    if (day === "") {
      return;
    }
    let ignore = false;
    api<Reconciliation>(`/members/import-reconciliation?date=${day}`, { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setCheck(answer);
          setSample(sampleOf(answer.entries));
          setError(null);
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setCheck(null);
          setError(errorMessage(failure));
        }
      });
    return () => {
      ignore = true;
    };
  }, [day]);

  const rows =
    check === null
      ? []
      : [
          { label: "Still active", paper: countOf(paperActive), entered: check.stillActive },
          { label: "Already expired", paper: countOf(paperExpired), entered: check.alreadyExpired },
        ];
  const paperDone = rows.length > 0 && rows.every((row) => row.paper !== null);
  const matches = rows.every((row) => row.paper === row.entered);

  return (
    <section className="import-check" aria-label="Import check">
      <h1>Import check{check !== null && `, go-live day ${longDate(check.goLiveDay)}`}</h1>
      <p>
        Compare the members typed in from the logbook and wall list with your paper count. Each
        member counts by the date carried over from the paper, even if they renewed since.
      </p>
      <div className="no-print">
        <TextField
          label="Go-live day"
          type="date"
          value={day}
          onChange={(event) => {
            setDay(event.target.value);
          }}
        />
        <TextField
          label="Still active on paper"
          type="number"
          min={0}
          value={paperActive}
          onChange={(event) => {
            setPaperActive(event.target.value);
          }}
        />
        <TextField
          label="Already expired on paper"
          type="number"
          min={0}
          value={paperExpired}
          onChange={(event) => {
            setPaperExpired(event.target.value);
          }}
        />
        <button
          type="button"
          disabled={check === null}
          onClick={() => {
            window.print();
          }}
        >
          Print for signing
        </button>
      </div>
      {error !== null && <p role="alert">{error}</p>}
      {check === null && error === null && <p>Loading…</p>}
      {check !== null && (
        <>
          <table>
            <thead>
              <tr>
                <th scope="col">Status on go-live day</th>
                <th scope="col">On paper</th>
                <th scope="col">Typed in</th>
                <th scope="col">Difference</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td>{row.paper ?? "—"}</td>
                  <td>{row.entered}</td>
                  <td>{row.paper === null ? "—" : row.entered - row.paper}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {paperDone &&
            (matches ? (
              <p role="status">The typed-in totals match the paper.</p>
            ) : (
              <p role="alert">
                The typed-in totals differ from the paper. Find the missing, extra, or wrong entries
                in the list below before going live.
              </p>
            ))}

          <h2>Check these {sample.length} against the paper</h2>
          <p>Each name and date must match the logbook or wall list exactly.</p>
          <ol aria-label="Entries to check">
            {sample.map((entry) => (
              <li key={entry.id}>
                {entry.name}, active through {longDate(entry.expiresOn)}
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="no-print"
            onClick={() => {
              setSample(sampleOf(check.entries));
            }}
          >
            Pick {SAMPLE_SIZE} others
          </button>

          <details>
            <summary>All {check.entries.length} typed-in members</summary>
            <ol aria-label="All typed-in members">
              {check.entries.map((entry) => (
                <li key={entry.id}>
                  {entry.name}, active through {longDate(entry.expiresOn)}
                </li>
              ))}
            </ol>
          </details>

          <p className="signature">Owner's signature: ______________________ Date: ____________</p>
        </>
      )}
    </section>
  );
}
