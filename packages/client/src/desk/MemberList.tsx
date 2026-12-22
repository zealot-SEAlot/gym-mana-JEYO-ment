// The desk's member list (R10, U7): every member with a status color and the status word beside
// it, so status never depends on color alone, their expiry, and a link to renew them. A name box
// narrows the list. ExpiringSoon.tsx shows the same list cut to members expiring soon (R12).
import { STATUS_WORDS } from "@jeyos/shared";
import type { MembershipStatus } from "@jeyos/shared";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { api } from "../api.ts";
import { errorMessage, longDate, TextField } from "../forms.tsx";

/** One row of GET /api/members. */
export interface ListedMember {
  id: number;
  name: string;
  expiresOn: string | null;
  status: MembershipStatus;
}

/** The colored mark and the word, as one piece of text a screen reader reads as the word. */
export function StatusWord({ status }: { status: MembershipStatus }) {
  return <span className={`status status-${status}`}>{STATUS_WORDS[status]}</span>;
}

/** Loads GET /api/members once, for today. null while loading. */
export function useMembers(): { members: ListedMember[] | null; error: string | null } {
  const [members, setMembers] = useState<ListedMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // An answer that arrives after the screen closed is ignored
    let ignore = false;
    api<ListedMember[]>("/members", { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setMembers(answer);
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

  return { members, error };
}

/** The member's rows: name, status, expiry, and the renew link. */
export function MemberRows({ members }: { members: readonly ListedMember[] }) {
  return (
    <ul className="member-list">
      {members.map((member) => (
        <li key={member.id}>
          <strong>
            <Link to={`/desk/members/${String(member.id)}`}>{member.name}</Link>
          </strong>{" "}
          <StatusWord status={member.status} />{" "}
          <span>
            {member.expiresOn === null
              ? "Never active"
              : `${member.status === "expired" ? "Expired" : "Active through"} ${longDate(member.expiresOn)}`}
          </span>{" "}
          <Link to={`/desk/renew?member=${String(member.id)}`}>
            Renew <span className="visually-hidden">{member.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MemberList() {
  const { members, error } = useMembers();
  const [search, setSearch] = useState("");

  const wanted = search.trim().toLowerCase();
  const shown = members?.filter((member) => member.name.toLowerCase().includes(wanted)) ?? [];

  return (
    <>
      <h1>Members</h1>
      {error !== null && <p role="alert">{error}</p>}
      <TextField
        label="Find by name"
        type="search"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
        }}
      />
      {members === null && error === null && <p>Loading…</p>}
      {members !== null && shown.length === 0 && (
        <p>{members.length === 0 ? "No members yet." : "No member has that name."}</p>
      )}
      <MemberRows members={shown} />
    </>
  );
}
