// How a reminder leaves the hosted service (U19 step 4). No email or SMS provider is chosen yet
// (ops/ONLINE-SETUP.md), so the job talks to a one-method ReminderSender, and nothing here needs a
// new package.
//
// SMS is not built. The plan's choice is Semaphore, at about ₱0.50 a message, if the owner wants
// texts; that is still the owner's open question. Until then a member with a phone number but no
// email gets no reminder. Adding it means a second sender here that posts to Semaphore's API, and
// a phone column in the choice of address in schedule.ts.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface ReminderEmail {
  to: string;
  subject: string;
  text: string;
}

export interface ReminderSender {
  /** Resolves once the provider has taken the email, and throws when it refuses. */
  send(email: ReminderEmail): Promise<void>;
}

/**
 * Writes each email as a text file in a folder instead of sending it, for trying the reminders on
 * your own PC. Nothing leaves the machine.
 */
export function folderSender(folder: string): ReminderSender {
  return {
    send({ to, subject, text }) {
      mkdirSync(folder, { recursive: true });
      // 0o600: the file holds a member's email address, so only the service's account reads it
      writeFileSync(
        join(folder, `${randomUUID()}.txt`),
        `To: ${to}\nSubject: ${subject}\n\n${text}\n`,
        { mode: 0o600 },
      );
      return Promise.resolve();
    },
  };
}

/** An email provider's HTTPS address, its key from the host's secret settings, and the sender. */
export interface EmailApiSettings {
  url: string;
  key: string;
  from: string;
}

/**
 * Sends through an email provider's web API with Node's own fetch: one POST of JSON
 * { from, to, subject, text } with the key as a Bearer token. Several providers take exactly that
 * shape; one that names the fields differently needs only the body below changed.
 */
export function emailApiSender(settings: EmailApiSettings): ReminderSender {
  return {
    async send({ to, subject, text }) {
      const response = await fetch(settings.url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${settings.key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ from: settings.from, to, subject, text }),
        // A provider that never answers mustn't hold up the other reminders forever
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        // The status only: the reply could repeat the member's address, which logs never hold
        throw new Error(`The email provider refused a reminder: ${String(response.status)}`);
      }
    },
  };
}
