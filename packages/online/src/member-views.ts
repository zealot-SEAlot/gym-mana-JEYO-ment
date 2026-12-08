// A member's own page on the hosted service (R37, R43, U18 step 6): their door code as a QR
// picture and as text, their expiry date, their visits, and the coaching sessions bought for them.
// Which member is never read from the address or the form, only from the session, so a signed-in
// member can't ask for anyone else's. Read-only, like the owner's view.
import type Database from "better-sqlite3";
import { encode } from "uqr";

import { html, page } from "./html.ts";
import type { Html } from "./html.ts";
import { gymDate, gymTime, lastUpdated, STALE_NOTICES } from "./owner-views.ts";
import type { LiveCopy } from "./restore-latest.ts";

/**
 * The door code as a QR picture drawn in the page itself, one small square per dark module, like
 * the printed card (error correction M, R9). Built with html``, so even the drawing is escaped;
 * the page's security policy allows no image from anywhere, so a picture file couldn't load.
 */
export function qrPicture(code: string): Html {
  const { data, size } = encode(code, { ecc: "M", border: 2 });
  const squares = data.flatMap((row, y) =>
    row.flatMap((dark, x) => (dark ? [`M${String(x)},${String(y)}h1v1h-1z`] : [])),
  );
  return html`<svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 ${size} ${size}"
    width="256"
    height="256"
    role="img"
    aria-label="Your door code as a QR picture"
  >
    <rect width="${size}" height="${size}" fill="#fff" />
    <path d="${squares.join("")}" fill="#000" />
  </svg>`;
}

// "2026-12-10", a Manila calendar day, as "Dec 10, 2026"
const day = (manilaDate: string) => gymDate.format(new Date(`${manilaDate}T00:00:00+08:00`));

function details(db: Database.Database, memberId: number, doorCode: string, now: Date): Html {
  const heartbeatAt = db.prepare<[], string>("SELECT heartbeat_at FROM copy_info").pluck().get()!;
  const member = db
    .prepare<[number], { name: string | null; expires_on: string | null }>(
      "SELECT name, expires_on FROM members WHERE id = ?",
    )
    .get(memberId);
  const visits = db
    .prepare<[number], string>(
      "SELECT checked_in_at FROM visits WHERE member_id = ? ORDER BY checked_in_at DESC",
    )
    .pluck()
    .all(memberId);
  const coaching = db
    .prepare<[number], { manila_date: string; name: string; quantity: number }>(
      "SELECT manila_date, name, quantity FROM coaching_sessions WHERE member_id = ? ORDER BY manila_date DESC",
    )
    .all(memberId);

  return html`<p>${member?.name ?? ""} · Member no. ${memberId}</p>
    <h2>Your door code</h2>
    <p>Show this at the door, or tell the desk the code below.</p>
    ${qrPicture(doorCode)}
    <p><code>${doorCode}</code></p>
    <h2>Your membership</h2>
    <p>
      ${
        member?.expires_on == null
          ? "Not active. Renew at the desk."
          : `Your last day is ${day(member.expires_on)}.`
      }
    </p>
    <h2>Your visits</h2>
    ${
      visits.length === 0
        ? html`<p>No visits yet.</p>`
        : html`<ul>
            ${visits.map((at) => {
              const when = new Date(at);
              return html`<li>${gymDate.format(when)}, ${gymTime.format(when)}</li>`;
            })}
          </ul>`
    }
    <h2>Your coaching sessions</h2>
    ${
      coaching.length === 0
        ? html`<p>No coaching sessions bought yet.</p>`
        : html`<table>
            <tr>
              <th>Day</th>
              <th>Session</th>
              <th class="n">Sessions</th>
            </tr>
            ${coaching.map(
              (session) =>
                html`<tr>
                  <td>${day(session.manila_date)}</td>
                  <td>${session.name}</td>
                  <td class="n">${session.quantity}</td>
                </tr>`,
            )}
          </table>`
    }
    <p>
      ${lastUpdated(heartbeatAt, now)}. Visits and renewals at the gym show here once the gym PC
      sends a newer copy.
    </p>`;
}

/** The whole page for the signed-in member, with only their own details. */
export function memberPage(
  copy: LiveCopy,
  signedIn: { memberId: number; doorCode: string; csrfToken: string },
  now: Date,
): string {
  return page(
    "Your membership",
    html`<h1>Jeyo's Hardhit: your membership</h1>
      ${
        copy.problem === null
          ? ""
          : html`<p class="notice" role="status">${STALE_NOTICES[copy.problem]}</p>`
      }
      ${
        copy.db === null
          ? html`<p>No copy from the gym has arrived yet.</p>`
          : details(copy.db, signedIn.memberId, signedIn.doorCode, now)
      }
      <form method="post" action="/sign-out">
        <input type="hidden" name="csrf" value="${signedIn.csrfToken}" />
        <button type="submit">Sign out</button>
      </form>`,
  );
}
