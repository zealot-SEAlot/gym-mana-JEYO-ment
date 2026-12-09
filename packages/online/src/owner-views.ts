// The owner's view from home (R35, R36, U17 step 3): today's sales, attendance, stock, and
// expiring members, read from the values the gym PC stored in the published copy and stamped
// with that copy's heartbeat. Read-only: nothing here can change anything.
import { formatCentavos } from "@jeyos/shared";
import type Database from "better-sqlite3";

import { html, page } from "./html.ts";
import type { Html } from "./html.ts";
import type { LiveCopy, RestoreProblem } from "./restore-latest.ts";

export const gymTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  timeStyle: "short",
});
export const gymDate = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "medium",
});

/** "2026-12-10", a Manila calendar day, as "Dec 10, 2026". */
export const gymDay = (manilaDate: string) =>
  gymDate.format(new Date(`${manilaDate}T00:00:00+08:00`));

// What the owner reads when the newest copy was refused (restore-latest.ts)
export const STALE_NOTICES: Record<RestoreProblem, string> = {
  unreachable: "The online storage couldn't be reached, so this may not be the newest copy.",
  bad_signature: "The newest copy wasn't signed by the gym PC, so it was ignored.",
  damaged: "The newest copy was damaged, so it was ignored.",
  newer_schema: "The newest copy needs a newer version of this service, so it was ignored.",
  older_schema: "The newest copy came from an older gym PC release, so it was ignored.",
  not_newer: "The copy in storage is older than the one shown here, so it was ignored.",
};

/** "last updated 4:10 PM" on the copy's own day, with the date added on any other day. */
export function lastUpdated(heartbeatAt: string, now: Date): string {
  const at = new Date(heartbeatAt);
  const time = gymTime.format(at);
  return gymDate.format(at) === gymDate.format(now)
    ? `last updated ${time}`
    : `last updated ${gymDate.format(at)}, ${time}`;
}

interface Totals {
  cash_centavos: number;
  e_wallet_centavos: number;
  total_centavos: number;
  membership_income_centavos: number;
  day_pass_income_centavos: number;
  sales_income_centavos: number;
  check_ins: number;
  member_check_ins: number;
  walk_in_check_ins: number;
}

const peso = (centavos: number) => formatCentavos(centavos);

function row(label: string, value: string | number): Html {
  return html`<tr>
    <th scope="row">${label}</th>
    <td class="n">${value}</td>
  </tr>`;
}

function views(db: Database.Database, now: Date): Html {
  const info = db
    .prepare<[], { heartbeat_at: string }>("SELECT heartbeat_at FROM copy_info")
    .get()!;
  const totals = db.prepare<[], Totals>("SELECT * FROM today_totals").get()!;
  const sales = db
    .prepare<[], { name: string; quantity: number; total_centavos: number }>(
      "SELECT name, quantity, total_centavos FROM today_sales ORDER BY name",
    )
    .all();
  const stock = db
    .prepare<[], { name: string; stock_count: number; warning: string | null }>(
      "SELECT name, stock_count, warning FROM stock ORDER BY name",
    )
    .all();
  const expiring = db
    .prepare<[], { id: number; name: string | null; phone: string | null; expires_on: string }>(
      `SELECT m.id, m.name, m.phone, e.expires_on FROM expiring_soon e
       JOIN members m ON m.id = e.member_id ORDER BY e.expires_on, m.id`,
    )
    .all();

  return html`<p>
      <strong>${lastUpdated(info.heartbeat_at, now)}</strong>. Changes at the gym show here once the
      gym PC sends a newer copy, every five minutes while its internet is up.
    </p>

    <h2>Today's sales</h2>
    <table>
      ${row("Cash", peso(totals.cash_centavos))}
      ${row("GCash and Maya", peso(totals.e_wallet_centavos))}
      ${row("Total taken", peso(totals.total_centavos))}
      ${row("Memberships", peso(totals.membership_income_centavos))}
      ${row("Day passes", peso(totals.day_pass_income_centavos))}
      ${row("Products and shakes", peso(totals.sales_income_centavos))}
    </table>
    ${
      sales.length === 0
        ? html`<p>No product or shake sold yet today.</p>`
        : html`<table>
            <tr>
              <th>Product</th>
              <th class="n">Sold</th>
              <th class="n">Amount</th>
            </tr>
            ${sales.map(
              (sale) =>
                html`<tr>
                  <td>${sale.name}</td>
                  <td class="n">${sale.quantity}</td>
                  <td class="n">${peso(sale.total_centavos)}</td>
                </tr>`,
            )}
          </table>`
    }

    <h2>Today's attendance</h2>
    <table>
      ${row("All visits", totals.check_ins)} ${row("Members", totals.member_check_ins)}
      ${row("Walk-ins", totals.walk_in_check_ins)}
    </table>

    <h2>Stock</h2>
    ${
      stock.length === 0
        ? html`<p>No shelf items yet.</p>`
        : html`<table>
            <tr>
              <th>Item</th>
              <th class="n">Count</th>
              <th>Warning</th>
            </tr>
            ${stock.map(
              (item) =>
                html`<tr>
                  <td>${item.name}</td>
                  <td class="n">${item.stock_count}</td>
                  <td>
                    ${item.warning === "out_of_stock" ? "Out of stock" : item.warning === "low_stock" ? "Low" : ""}
                  </td>
                </tr>`,
            )}
          </table>`
    }

    <h2>Members expiring soon</h2>
    ${
      expiring.length === 0
        ? html`<p>Nobody expires in the next week.</p>`
        : html`<table>
            <tr>
              <th>Member</th>
              <th>Phone</th>
              <th>Last day</th>
            </tr>
            ${expiring.map(
              // A member who declined the online backup has no name in the copy (R8)
              (member) =>
                html`<tr>
                  <td>
                    ${member.name ?? `Member no. ${member.id} (details kept at the gym only)`}
                  </td>
                  <td>${member.phone ?? ""}</td>
                  <td>${member.expires_on}</td>
                </tr>`,
            )}
          </table>`
    }`;
}

/** The whole page for the signed-in owner. csrfToken goes in the sign-out form. */
export function ownerPage(copy: LiveCopy, csrfToken: string, now: Date): string {
  return page(
    "Jeyo's Hardhit from home",
    html`<h1>Jeyo's Hardhit from home</h1>
      ${copy.problem === null ? "" : html`<p class="notice" role="status">${STALE_NOTICES[copy.problem]}</p>`}
      ${copy.db === null ? html`<p>No copy from the gym has arrived yet.</p>` : views(copy.db, now)}
      <form method="post" action="/sign-out">
        <input type="hidden" name="csrf" value="${csrfToken}" />
        <button type="submit">Sign out</button>
      </form>`,
  );
}
