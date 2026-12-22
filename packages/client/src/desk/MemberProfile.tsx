// A member's page at the desk (R8, R9, R59, U8), opened from the member list as /desk/members/12.
// Staff fix the phone and email, replace the photo, record a change of mind about the online
// backup, and replace a lost or shared card's code. The owner also changes the name and can erase
// the member (EraseMember.tsx). The server refuses staff those two anyway (KTD6).
import { CONSENT_TEXT, consentChangeSchema, editMemberSchema } from "@jeyos/shared";
import type { MembershipStatus } from "@jeyos/shared";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router";

import { api, ApiError } from "../api.ts";
import { useSignedIn } from "../auth/signed-in.ts";
import { errorMessage, fieldErrorsOf, longDate, TextField } from "../forms.tsx";
import type { Checked, FieldErrors } from "../forms.tsx";
import { CarryOverExpiry } from "../owner/CarryOverExpiry.tsx";
import { EraseMember } from "../owner/EraseMember.tsx";
import { MemberCard } from "../print/MemberCard.tsx";
import { MemberAccessCode } from "./MemberAccessCode.tsx";
import { StatusWord } from "./MemberList.tsx";
import { Checkbox, PhotoForm } from "./RegisterMemberPage.tsx";

// GET /api/members/:id
interface Profile {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  hasPhoto: boolean;
  onlineBackup: boolean;
  reminders: boolean;
  expiresOn: string | null;
  status: MembershipStatus;
}

export function MemberProfile() {
  const memberId = Number(useParams().id);
  const isOwner = useSignedIn()?.role === "owner";
  const [member, setMember] = useState<Profile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [erased, setErased] = useState(false);
  // Counts saved changes. Each one reloads the member, resets the forms to what was saved, and
  // makes the photo and QR addresses new, so the browser fetches the new pictures
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false;
    api<Profile>(`/members/${String(memberId)}`, { userStarted: true })
      .then((found) => {
        if (!ignore) {
          setMember(found);
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          setLoadError(errorMessage(failure, { member_not_found: "That member isn't on file." }));
        }
      });
    return () => {
      ignore = true;
    };
  }, [memberId, version]);

  function saved(message: string) {
    setNotice(message);
    setVersion((count) => count + 1);
  }

  if (erased) {
    return (
      <>
        <h1>Member erased</h1>
        <p role="status">
          Their details, photo, and code are gone. Their payments and check-ins stay in the reports
          without a name.
        </p>
        <p>
          <Link to="/desk/members">Back to the member list</Link>
        </p>
      </>
    );
  }
  if (member === null) {
    return (
      <>
        <h1>Member</h1>
        {loadError === null ? <p>Loading…</p> : <p role="alert">{loadError}</p>}
        <p>
          <Link to="/desk/members">Back to the member list</Link>
        </p>
      </>
    );
  }

  return (
    <>
      <h1>{member.name}</h1>
      <p className="profile-status">
        <StatusWord status={member.status} />{" "}
        {member.expiresOn === null ? "Never active" : `Expiry ${longDate(member.expiresOn)}`}{" "}
        <Link to={`/desk/renew?member=${String(member.id)}`}>
          Renew <span className="visually-hidden">{member.name}</span>
        </Link>
      </p>
      {notice !== null && <p role="status">{notice}</p>}
      <div className="profile">
        <ContactForm
          key={`contact-${String(version)}`}
          member={member}
          isOwner={isOwner}
          onSaved={saved}
        />
        <div>
          {member.hasPhoto && (
            <img
              className="member-photo"
              src={`/api/members/${String(member.id)}/photo?v=${String(version)}`}
              alt={`Photo of ${member.name}`}
            />
          )}
          <PhotoForm
            key={`photo-${String(version)}`}
            memberId={member.id}
            heading={member.hasPhoto ? "Replace the photo" : "Add a photo"}
            onSaved={() => {
              saved("Photo saved.");
            }}
          />
        </div>
        <ConsentForm key={`consent-${String(version)}`} member={member} onSaved={saved} />
        <div>
          <MemberCard memberId={member.id} name={member.name} version={version} />
          <ReplaceCode member={member} onSaved={saved} />
        </div>
        <section>
          <MemberAccessCode
            key={`login-${String(version)}`}
            memberId={member.id}
            name={member.name}
            onlineBackup={member.onlineBackup}
          />
        </section>
        {/* The owner retypes a carried-over date here after voiding a wrong one on Corrections
          (U21, R44). The server refuses a second one while the first still stands */}
        {isOwner && <CarryOverExpiry memberId={member.id} name={member.name} />}
        {isOwner && (
          <EraseMember
            memberId={member.id}
            name={member.name}
            onErased={() => {
              setErased(true);
            }}
          />
        )}
      </div>
    </>
  );
}

/**
 * Sends a checked form and shows the server's field errors the same way as the screen's own. The
 * one form helper this page's three small forms share.
 */
async function send(
  checked: Checked,
  path: string,
  method: "PATCH" | "POST",
  show: (fields: FieldErrors, error: string | null) => void,
  words: Partial<Record<string, string>> = {},
): Promise<boolean> {
  if (!checked.success) {
    show(fieldErrorsOf(checked.error.issues), null);
    return false;
  }
  try {
    await api(path, { method, body: checked.data, userStarted: true });
    show({}, null);
    return true;
  } catch (failure) {
    show(
      failure instanceof ApiError && failure.code === "invalid_request"
        ? (failure.details as { fields: FieldErrors }).fields
        : {},
      errorMessage(failure, words),
    );
    return false;
  }
}

function ContactForm({
  member,
  isOwner,
  onSaved,
}: {
  member: Profile;
  isOwner: boolean;
  onSaved: (message: string) => void;
}) {
  const [name, setName] = useState(member.name);
  const [phone, setPhone] = useState(member.phone ?? "");
  const [email, setEmail] = useState(member.email ?? "");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    // Staff never send a name: only the owner may change it (R59)
    const form = isOwner ? { name, phone, email } : { phone, email };
    const ok = await send(
      editMemberSchema.safeParse(form),
      `/members/${String(member.id)}`,
      "PATCH",
      (fields, sentence) => {
        setFieldErrors(fields);
        setError(sentence);
      },
      { name_needs_owner: "Only the owner can change a member's name." },
    );
    setBusy(false);
    if (ok) {
      onSaved("Contact details saved.");
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h2>Contact details</h2>
      {error !== null && <p role="alert">{error}</p>}
      {isOwner ? (
        <TextField
          label="Name"
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          errors={fieldErrors.name}
        />
      ) : (
        <p>Only the owner can change the name.</p>
      )}
      <TextField
        label="Mobile number"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        value={phone}
        onChange={(event) => {
          setPhone(event.target.value);
        }}
        errors={fieldErrors.phone}
      />
      <TextField
        label="Email (optional)"
        type="email"
        autoComplete="off"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
        errors={fieldErrors.email}
      />
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save contact details"}
      </button>
    </form>
  );
}

// A change of mind about the online backup or reminders (R8). Saying no to the backup moves the
// member's details and photo off it on the gym PC (KTD13)
function ConsentForm({ member, onSaved }: { member: Profile; onSaved: (message: string) => void }) {
  const [onlineBackup, setOnlineBackup] = useState(member.onlineBackup);
  const [reminders, setReminders] = useState(member.reminders);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const ok = await send(
      consentChangeSchema.safeParse({
        consentTextVersion: CONSENT_TEXT.version,
        onlineBackup,
        reminders,
      }),
      `/members/${String(member.id)}/consents`,
      "POST",
      (fields, sentence) => {
        setFieldErrors(fields);
        setError(fields.consentTextVersion?.join(" ") ?? sentence);
      },
    );
    setBusy(false);
    if (ok) {
      onSaved("Answers saved.");
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h2>Online backup and reminders</h2>
      {error !== null && <p role="alert">{error}</p>}
      <fieldset className="consent">
        <legend>Read each one to the member and tick what they agree to now</legend>
        <Checkbox
          checked={onlineBackup}
          onChange={(checked) => {
            setOnlineBackup(checked);
            // Reminders are sent from the online copy, so they go with it (R8, R38)
            if (!checked) {
              setReminders(false);
            }
          }}
          errors={fieldErrors.onlineBackup}
        >
          <strong>Keep an online backup copy.</strong> {CONSENT_TEXT.onlineBackup}
        </Checkbox>
        <Checkbox
          checked={reminders}
          onChange={setReminders}
          disabled={!onlineBackup}
          errors={fieldErrors.reminders}
        >
          <strong>Send me expiry reminders.</strong> {CONSENT_TEXT.reminders}
        </Checkbox>
      </fieldset>
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save answers"}
      </button>
    </form>
  );
}

// A lost or shared card (R9). The old card stops opening the door, so staff confirm first
function ReplaceCode({ member, onSaved }: { member: Profile; onSaved: (message: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function replace() {
    if (
      !window.confirm(
        `Give ${member.name} a new code? Their old card stops opening the door right away.`,
      )
    ) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api(`/members/${String(member.id)}/code`, { method: "POST", userStarted: true });
      onSaved("New code made. Print the new card: the old one no longer opens the door.");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error !== null && <p role="alert">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void replace();
        }}
      >
        Replace lost or shared code
      </button>
    </>
  );
}
