// Check-in by name at the desk (R16, R18, U5b), for a member who forgot their card or whose phone
// died. It uses up the day's scan, like a door scan. A member who already used it today scans at
// the door, and staff press "Check in anyway" on that rejection in the door feed (KTD8).
import { manilaDate } from "@jeyos/shared";
import { useState } from "react";
import type { FormEvent } from "react";

import { api } from "../api.ts";
import { errorMessage, TextField } from "../forms.tsx";

// One row of GET /api/members?name=
interface Found {
  id: number;
  name: string;
  hasPhoto: boolean;
  // The last active day, or null for a member never made active
  expiresOn: string | null;
}

export function CheckInByName() {
  const [name, setName] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The Manila day of the search, to tell active members from expired ones
  const [today, setToday] = useState("");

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

  async function checkIn(member: Found) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api("/check-ins", { method: "POST", body: { memberId: member.id }, userStarted: true });
      setMessage(`${member.name} is checked in.`);
    } catch (caught) {
      setError(
        errorMessage(caught, {
          already_used_today: `${member.name} already used today's scan. Ask them to scan at the door, then press "Check in anyway" in the door feed.`,
          expired: `${member.name}'s membership has expired. Renew it first.`,
          member_not_found: `${member.name} is no longer on file.`,
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Check in by name</h1>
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
                      : "Expired: renew before check-in"}
                  </p>
                  <button
                    type="button"
                    disabled={busy || !active}
                    onClick={() => {
                      void checkIn(member);
                    }}
                  >
                    Check in {member.name}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
    </>
  );
}
