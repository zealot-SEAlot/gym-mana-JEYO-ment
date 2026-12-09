// Check-in by name at the desk (R16, R18, U5b), for a member who forgot their card or whose phone
// died. It uses up the day's scan, like a door scan. A member who already used it today scans at
// the door, and staff press "Check in anyway" on that rejection in the door feed (KTD8).
// With afterOutage, it types in a visit from the power cut's paper log at the paper's time
// instead, and offers each member's paper renewal too (R46, U13).
import { manilaDate, paperCheckInSchema } from "@jeyos/shared";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router";

import { api, ApiError } from "../api.ts";
import {
  BACK_ENTRY_WORDS,
  errorMessage,
  fieldErrorsOf,
  PaperTimeField,
  TextField,
} from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

// One row of GET /api/members?name=
interface Found {
  id: number;
  name: string;
  hasPhoto: boolean;
  // The last active day, or null for a member never made active
  expiresOn: string | null;
}

export function CheckInByName({ afterOutage = false }: { afterOutage?: boolean }) {
  const [name, setName] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The Manila day of the search, to tell active members from expired ones
  const [today, setToday] = useState("");
  // The paper log's time, kept for the next line of the log
  const [paperTime, setPaperTime] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      setToday(manilaDate(new Date()));
      setFound(
        await api<Found[]>(`/members?name=${encodeURIComponent(name)}`, { userStarted: true }),
      );
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  // The request for this mode: now at the desk, or the paper log's time after a power cut
  function request(member: Found): { path: string; body: unknown } | null {
    if (!afterOutage) {
      return { path: "/check-ins", body: { memberId: member.id } };
    }
    const parsed = paperCheckInSchema.safeParse({ memberId: member.id, occurredAt: paperTime });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return null;
    }
    setFieldErrors({});
    return { path: "/outage/check-ins", body: parsed.data };
  }

  async function checkIn(member: Found) {
    setError(null);
    setMessage(null);
    const sending = request(member);
    if (sending === null) {
      return;
    }
    setBusy(true);
    try {
      await api(sending.path, { method: "POST", body: sending.body, userStarted: true });
      setMessage(
        afterOutage
          ? `${member.name}'s visit from the paper log is saved.`
          : `${member.name} is checked in.`,
      );
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "invalid_request") {
        setFieldErrors((caught.details as { fields: FieldErrors }).fields);
      }
      setError(
        errorMessage(
          caught,
          afterOutage
            ? {
                ...BACK_ENTRY_WORDS,
                // The daily report lists these too, so the paper record isn't lost
                already_used_today: `${member.name} already has a visit on that day, so this one wasn't saved. The daily report lists it.`,
                expired: `${member.name}'s membership had expired on that day, so this visit wasn't saved. The daily report lists it.`,
                member_not_found: `${member.name} is no longer on file.`,
                invalid_request: "Check the time on the paper log.",
              }
            : {
                already_used_today: `${member.name} already used today's scan. Ask them to scan at the door, then press "Check in anyway" in the door feed.`,
                expired: `${member.name}'s membership has expired. Renew it first.`,
                member_not_found: `${member.name} is no longer on file.`,
              },
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {afterOutage ? <h2>A member's visit or renewal</h2> : <h1>Check in by name</h1>}
      {afterOutage && (
        <PaperTimeField value={paperTime} onChange={setPaperTime} errors={fieldErrors.occurredAt} />
      )}
      <form
        role="search"
        onSubmit={(event) => {
          void search(event);
        }}
      >
        <TextField
          label="Member name"
          name="name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <button type="submit">Search</button>
      </form>
      {message !== null && <p role="status">{message}</p>}
      {error !== null && <p role="alert">{error}</p>}
      {found !== null &&
        (found.length === 0 ? (
          <p>No member has that name.</p>
        ) : (
          <ul className="door-feed" aria-label="Members found">
            {found.map((member) => {
              // The expiry date is the last active day (R55); YYYY-MM-DD text compares as days
              const active = member.expiresOn !== null && today <= member.expiresOn;
              return (
                <li key={member.id} className="door-event">
                  {member.hasPhoto && (
                    <img
                      className="member-photo"
                      src={`/api/members/${member.id}/photo`}
                      alt={`Photo of ${member.name}`}
                    />
                  )}
                  <p>
                    <strong>{member.name}</strong>
                  </p>
                  <p>
                    {active
                      ? `Active through ${member.expiresOn}`
                      : afterOutage
                        ? `Expiry ${member.expiresOn ?? "none"}`
                        : "Expired: renew before check-in"}
                  </p>
                  <button
                    type="button"
                    // A paper visit is judged by its own day on the server: the member may have
                    // been active then and expired since
                    disabled={busy || (!active && !afterOutage)}
                    onClick={() => {
                      void checkIn(member);
                    }}
                  >
                    Check in {member.name}
                  </button>
                  {afterOutage && (
                    <Link to={`/desk/paper-log?kind=renewal&member=${String(member.id)}`}>
                      Renew {member.name}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
    </>
  );
}
