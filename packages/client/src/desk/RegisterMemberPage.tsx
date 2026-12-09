// Registering a member at the desk (R8, U4): name, mobile number, optional email, and the three
// consent answers. Once saved, the same screen takes the optional photo, so a refused or skipped
// photo never blocks the registration itself, and shows the member's card to print. The owner's
// "Add existing member" screen is this one with existingMember set: it also asks for the expiry date
// from the logbook (R44).
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api, ApiError } from "../api.ts";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";
import { CarryOverExpiry } from "../owner/CarryOverExpiry.tsx";
import { MemberCard } from "../print/MemberCard.tsx";

// The saved member: the id POST /api/members answered, and the name to show
interface Registered {
  id: number;
  name: string;
}

export function RegisterMemberPage({ existingMember = false }: { existingMember?: boolean }) {
  const [registered, setRegistered] = useState<Registered | null>(null);

  return (
    <>
      <h1>{existingMember ? "Add an existing member" : "Register a member"}</h1>
      {registered === null ? (
        <RegisterForm onRegistered={setRegistered} />
      ) : (
        <RegisteredMember
          member={registered}
          existingMember={existingMember}
          onAnother={() => {
            setRegistered(null);
          }}
        />
      )}
    </>
  );
}

function RegisterForm({ onRegistered }: { onRegistered: (member: Registered) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [storeOnGymPc, setStoreOnGymPc] = useState(false);
  const [onlineBackup, setOnlineBackup] = useState(false);
  const [reminders, setReminders] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = registerMemberSchema.safeParse({
      name,
      phone,
      email,
      // The version of the text this screen showed, so the server records what the member read
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc,
      onlineBackup,
      reminders,
    });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const { id } = await api<{ id: number }>("/members", {
        method: "POST",
        body: parsed.data,
        userStarted: true,
      });
      onRegistered({ id, name: parsed.data.name });
    } catch (error) {
      // The server checks the same rules. The one this screen can't catch is an older consent
      // text, when the screen was left open across an update
      const fields =
        error instanceof ApiError && error.code === "invalid_request"
          ? (error.details as { fields: FieldErrors }).fields
          : {};
      setFieldErrors(fields);
      setFormError(fields.consentTextVersion?.join(" ") ?? errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void register(event);
      }}
    >
      {formError !== null && <p role="alert">{formError}</p>}
      <TextField
        label="Name"
        name="name"
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        errors={fieldErrors.name}
      />
      <TextField
        label="Mobile number"
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        placeholder="0917 123 4567"
        value={phone}
        onChange={(event) => {
          setPhone(event.target.value);
        }}
        errors={fieldErrors.phone}
      />
      <TextField
        label="Email (optional)"
        name="email"
        type="email"
        autoComplete="off"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
        errors={fieldErrors.email}
      />
      <fieldset className="consent">
        <legend>Read each one to the member and tick what they agree to</legend>
        <Checkbox
          checked={storeOnGymPc}
          onChange={setStoreOnGymPc}
          errors={fieldErrors.storeOnGymPc}
        >
          <strong>Keep my details on the gym PC (required).</strong> {CONSENT_TEXT.storeOnGymPc}
        </Checkbox>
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
        {busy ? "Registering…" : "Register member"}
      </button>
    </form>
  );
}

/**
 * A tick box whose label is the consent sentence, with its error read out like a text field's.
 * The member page uses it too, for a change of mind (U8).
 */
export function Checkbox({
  checked,
  onChange,
  disabled = false,
  errors = [],
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  errors?: string[] | undefined;
  children: ReactNode;
}) {
  const errorId = useId();
  const hasErrors = errors.length > 0;
  return (
    <div className="field">
      <label className="checkbox">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-invalid={hasErrors}
          aria-describedby={hasErrors ? errorId : undefined}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
        />
        <span>{children}</span>
      </label>
      {hasErrors && (
        <p id={errorId} className="field-error">
          {errors.join(" ")}
        </p>
      )}
    </div>
  );
}

function RegisteredMember({
  member,
  existingMember,
  onAnother,
}: {
  member: Registered;
  existingMember: boolean;
  onAnother: () => void;
}) {
  const [hasPhoto, setHasPhoto] = useState(false);

  return (
    <>
      <p role="status">Registered {member.name}.</p>
      {existingMember && <CarryOverExpiry memberId={member.id} name={member.name} />}
      {hasPhoto ? (
        <img
          className="member-photo"
          src={`/api/members/${member.id}/photo`}
          alt={`Photo of ${member.name}`}
        />
      ) : (
        <PhotoForm
          memberId={member.id}
          onSaved={() => {
            setHasPhoto(true);
          }}
        />
      )}
      <MemberCard memberId={member.id} name={member.name} />
      <button type="button" onClick={onAnother}>
        Register another member
      </button>
    </>
  );
}

/**
 * The optional photo (R8). On a phone or tablet the button opens the back camera; on the gym PC it
 * opens a file picker. The server checks and shrinks the picture, so anything goes up as picked.
 * The member page uses it to replace a photo (R59), with its own heading.
 */
export function PhotoForm({
  memberId,
  onSaved,
  heading = "Photo (optional)",
}: {
  memberId: number;
  onSaved: () => void;
  heading?: string;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (photo === null) {
      setError("Take or choose a photo first, or skip it.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api(`/members/${memberId}/photo`, { method: "POST", body: photo, userStarted: true });
      onSaved();
    } catch (failure) {
      setError(
        errorMessage(failure, {
          not_a_photo: "That file isn't a photo. Use a JPEG, PNG, or WebP picture.",
          // express.raw stops at 10 MB with 413, which errors.ts sends as bad_request
          bad_request: "That photo is too big. Use one under 10 MB.",
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h2>{heading}</h2>
      <p>The door and desk show it at each check-in. A member may say no.</p>
      {error !== null && <p role="alert">{error}</p>}
      <label>
        Take or choose a photo
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          onChange={(event) => {
            setPhoto(event.target.files?.[0] ?? null);
          }}
        />
      </label>
      <button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save photo"}
      </button>
    </form>
  );
}
