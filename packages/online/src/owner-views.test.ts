import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

import { escapeHtml } from "./html.ts";
import { lastUpdated, ownerPage } from "./owner-views.ts";
import type { LiveCopy } from "./restore-latest.ts";
import { buildCopy } from "./test-copy.ts";

const manila = (dayAndTime: string) => new Date(`${dayAndTime}+08:00`);
const liveCopy = (bytes: Buffer): LiveCopy => ({
  db: new Database(bytes, { readonly: true }),
  problem: null,
});
// The page with the layout's spaces and line breaks around tags taken out, so a test reads the
// cells the owner sees
const pageText = (...args: Parameters<typeof ownerPage>) =>
  ownerPage(...args)
    .replace(/\s+/g, " ")
    .replace(/> /g, ">")
    .replace(/ </g, "<");

describe("the owner's view from home (R35, R36)", () => {
  it("shows the 4:10 PM copy as last updated 4:10 PM, without a 6:00 PM renewal (AE9)", () => {
    // The internet went down after the 4:10 PM copy; the 6:00 PM ₱800 renewal is only on the gym PC
    const at410 = liveCopy(
      buildCopy({ heartbeatAt: "2026-12-07T08:10:00.000Z", membershipIncomeCentavos: 0 }),
    );

    const page = pageText(at410, "csrf", manila("2026-12-07T19:00:00"));

    expect(page).toContain("last updated 4:10 PM");
    expect(page).toMatch(/Memberships<\/th><td class="n">₱0\.00/);

    // The gym PC reconnects and the next copy carries the renewal
    const at605 = liveCopy(
      buildCopy({ heartbeatAt: "2026-12-07T10:05:00.000Z", membershipIncomeCentavos: 80000 }),
    );
    const next = pageText(at605, "csrf", manila("2026-12-07T19:00:00"));
    expect(next).toContain("last updated 6:05 PM");
    expect(next).toMatch(/Memberships<\/th><td class="n">₱800\.00/);
    at410.db?.close();
    at605.db?.close();
  });

  it("adds the date when the copy is from another day", () => {
    expect(lastUpdated("2026-12-06T13:00:00.000Z", manila("2026-12-07T08:00:00"))).toBe(
      "last updated Dec 6, 2026, 9:00 PM",
    );
  });

  it("shows sales, attendance, stock, and expiring members, and a declined member without a name", () => {
    const copy = liveCopy(
      buildCopy({
        products: [
          { name: "Energy drink", stockCount: 0, warning: "out_of_stock" },
          { name: "Protein bar", stockCount: 3, warning: "low_stock" },
          { name: "Water", stockCount: 40, warning: null },
        ],
        expiring: [
          { id: 7, name: "Ana Cruz", expiresOn: "2026-12-09" },
          { id: 8, name: null, expiresOn: "2026-12-10" },
        ],
      }),
    );

    const page = pageText(copy, "csrf", manila("2026-12-07T19:00:00"));

    expect(page).toMatch(/Cash<\/th><td class="n">₱180\.00/);
    expect(page).toMatch(/All visits<\/th><td class="n">12/);
    expect(page).toMatch(/Walk-ins<\/th><td class="n">2/);
    expect(page).toContain('<td>Energy drink</td><td class="n">0</td><td>Out of stock</td>');
    expect(page).toContain('<td>Protein bar</td><td class="n">3</td><td>Low</td>');
    expect(page).toContain("<td>Ana Cruz</td>");
    expect(page).toContain("Member no. 8 (details kept at the gym only)");
    expect(page).not.toContain('class="notice"');
    copy.db?.close();
  });

  it("escapes every value, so a product named like a script shows as text", () => {
    const name = `<script>alert("x")</script>`;
    const copy = liveCopy(buildCopy({ products: [{ name, stockCount: 9, warning: null }] }));

    const page = pageText(copy, `"><b>`, manila("2026-12-07T19:00:00"));

    expect(page).not.toContain("<script>");
    expect(page).toContain(escapeHtml(name));
    expect(page).toContain('value="&quot;&gt;&lt;b&gt;"');
    copy.db?.close();
  });

  it("says so before the first copy arrives, and shows the stale notice when a newer one was refused", () => {
    expect(pageText({ db: null, problem: null }, "csrf", new Date())).toContain(
      "No copy from the gym has arrived yet.",
    );
    const copy = liveCopy(buildCopy());
    copy.problem = "newer_schema";

    const page = pageText(copy, "csrf", manila("2026-12-07T19:00:00"));

    expect(page).toContain("The newest copy needs a newer version of this service");
    expect(page).toContain("last updated 4:10 PM");
    copy.db?.close();
  });
});
