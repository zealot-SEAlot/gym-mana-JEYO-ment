// The member chooses their online password on a gym device at the desk (R37, U18), opened from
// their member page as /desk/members/12/online-password. They type the code staff gave them; the
// gym PC checks it once and keeps only the password's hash. Members never sign in on the gym PC:
// the password works on the hosted service after the gym PC's next copy (KTD3, KTD13).
import { setMemberPasswordSchema } from "@jeyos/shared";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router";

import { api, ApiError } from "../api.ts";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

export function SetMemberPassword() {
  const memberId = Number(useParams().id);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = setMemberPasswordSchema.safeParse({ memberId, code, password });
    if (!parsed.success || password !== again) {
      setFieldErrors({
        ...(parsed.success ? {} : fieldErrorsOf(parsed.error.issues)),
        ...(password === again ? {} : { again: ["The two passwords are different"] }),
      });
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api("/member-login/password", {
        method: "POST",
        body: parsed.data,
        userStarted: true,
      });
      setDone(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "invalid_request") {
        setFieldErrors((failure.details as { fields: FieldErrors }).fields);
      }
      setError(
        errorMessage(failure, {
          wrong_member_code: "That code is wrong. Check it against the desk screen.",
          member_code_expired: "That code has expired. Ask the desk for a new one.",
          no_online_backup:
            "This member said no to the online backup, so they can't have an online login.",
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <>
        <h1>Password set</h1>
        <p role="status">
          Sign in on the gym's online page with member number {memberId} and this password. It works
          there within five minutes, once the gym PC sends its next copy.
        </p>
        <p>
          <Link to={`/desk/members/${String(memberId)}`}>Back to the member</Link>
        </p>
      </>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h1>Choose your online password</h1>
      <p>Member number {memberId}. Type the code from the desk, then a password only you know.</p>
      {error !== null && <p role="alert">{error}</p>}
      <TextField
        label="Code from the desk"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        value={code}
        onChange={(event) => {
          setCode(event.target.value);
        }}
        errors={fieldErrors.code}
      />
      <TextField
        label="New password (at least 12 characters)"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
        errors={fieldErrors.password}
      />
      <TextField
        label="Type it again"
        type="password"
        autoComplete="new-password"
        value={again}
        onChange={(event) => {
          setAgain(event.target.value);
        }}
        errors={fieldErrors.again}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Set password"}
      </button>
    </form>
  );
}
