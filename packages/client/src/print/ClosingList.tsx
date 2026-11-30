// The member list to print for a power cut (R45, F6, U13). Staff print it at the owner's closing
// time, and during a power cut check members in by name from it, writing each visit, payment,
// and sale in the paper log. Printing shows only the list; app.css hides the rest of the page.
// ClosingPrompt asks for it at the closing time on the desk's door feed screen.
import { GYM_NAME, manilaTimeOfDay, STATUS_WORDS } from "@jeyos/shared";
import type { MembershipStatus } from "@jeyos/shared";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { api } from "../api.ts";
import { errorMessage, longDate } from "../forms.tsx";

// GET /api/outage/closing-list
interface ClosingListAnswer {
  day: string;
  members: { id: number; name: string; expiresOn: string; status: MembershipStatus }[];
}

export function ClosingList() {
  const [list, setList] = useState<ClosingListAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    api<ClosingListAnswer>("/outage/closing-list", { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setList(answer);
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
      <h1>Member list for a power cut</h1>
      <p>
        Print this at closing time and keep it at the desk. During a power cut, check members in by
        name from it and write every visit, payment, and sale in the paper log with its time.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      {list === null ? (
        error === null && <p>Loading…</p>
      ) : (
        <>
          <button
            type="button"
            onClick={() => {
              window.print();
            }}
          >
            Print list
          </button>
          <section className="closing-list" aria-label="Members who may go in">
            <h2>
              {GYM_NAME}: members as of {longDate(list.day)}
            </h2>
            {list.members.length === 0 ? (
              <p>No member is active.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Active through</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {list.members.map((member) => (
                    <tr key={member.id}>
                      <td>{member.name}</td>
                      <td>{longDate(member.expiresOn)}</td>
                      <td>{STATUS_WORDS[member.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}

/**
 * From the owner's closing time to midnight, asks the desk to print the list (R45). A browser
 * can't print without its dialog, so this asks rather than prints (plan risk table). It checks
 * the clock each minute; "Not now" hides it until the screen is opened again.
 */
export function ClosingPrompt() {
  const [closingTime, setClosingTime] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let ignore = false;
    // Not something the person did, so it never keeps a session alive (R52)
    api<{ closingTime: string }>("/outage/closing-time", { userStarted: false })
      .then((answer) => {
        if (!ignore) {
          setClosingTime(answer.closingTime);
        }
      })
      // No closing time, no prompt: the list can still be printed from the menu
      .catch(() => undefined);
    const timer = setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, []);

  // HH:mm text compares like the times it holds
  if (hidden || closingTime === null || manilaTimeOfDay(now) < closingTime) {
    return null;
  }
  return (
    <p role="status" className="closing-prompt">
      It's closing time. <Link to="/desk/closing-list">Print the member list</Link> for a power cut.{" "}
      <button
        type="button"
        onClick={() => {
          setHidden(true);
        }}
      >
        Not now
      </button>
    </p>
  );
}
