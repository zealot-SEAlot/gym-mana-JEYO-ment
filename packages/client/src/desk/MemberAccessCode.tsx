// The online login part of a member's page at the desk (R37, U18). Staff give the member a
// one-time code, and the member types it with a new password on this device (SetMemberPassword).
// A forgotten password works the same way: a new code replaces the old one. A member who declined
// the online backup can't have a login, since it runs from the online copy (R8, KTD13).
import { useState } from "react";
import { Link } from "react-router";

import { api } from "../api.ts";
import { errorMessage, gymTime } from "../forms.tsx";

export function MemberAccessCode({
  memberId,
  name,
  onlineBackup,
}: {
  memberId: number;
  name: string;
  onlineBackup: boolean;
}) {
  const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!onlineBackup) {
    return (
      <>
        <h2>Online login</h2>
        <p>
          {name} said no to the online backup, so they can't have an online login. Their card still
          opens the door. If they want one, tick the online backup above first.
        </p>
      </>
    );
  }

  async function give() {
    setError(null);
    setBusy(true);
    try {
      setIssued(
        await api<{ code: string; expiresAt: string }>("/member-login/codes", {
          method: "POST",
          body: { memberId },
          userStarted: true,
        }),
      );
    } catch (failure) {
      setError(
        errorMessage(failure, {
          no_online_backup: `${name} said no to the online backup, so they can't have an online login.`,
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Online login</h2>
      <p>
        {name} can see their door code, expiry, and visits from their own phone. Give them a code,
        then let them choose a password on this device. Also for a forgotten password.
      </p>
      {error !== null && <p role="alert">{error}</p>}
      {issued !== null && (
        <div role="status">
          <p>
            Code: <strong className="access-code">{issued.code}</strong>
          </p>
          <p>
            Works once, until {gymTime(issued.expiresAt)}. Member number: {memberId}.
          </p>
          <p>
            <Link to={`/desk/members/${String(memberId)}/online-password`}>
              Let {name} set the password now
            </Link>
          </p>
        </div>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void give();
        }}
      >
        {issued === null ? "Give an online login code" : "Give a new code"}
      </button>
    </>
  );
}
