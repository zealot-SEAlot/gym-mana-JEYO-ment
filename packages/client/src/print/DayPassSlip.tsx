// A walk-in's day-pass slip (R19, U9): gym name, QR code, the one day it is good for, and the
// price paid, at the member card's size so the same printer settings work. Printing shows only
// the slip; app.css hides the rest of the page. The walk-in can instead take a photo of the QR on
// the screen with their phone, which the door reads the same way. The QR picture comes from the
// server's guarded route, so the pass's token never sits in this page's script.
import { formatCentavos, GYM_NAME } from "@jeyos/shared";

import { longDate } from "../forms.tsx";

export function DayPassSlip({
  dayPassId,
  validOn,
  amountCentavos,
}: {
  dayPassId: number;
  validOn: string;
  amountCentavos: number;
}) {
  return (
    <section aria-label="Day pass slip">
      <h2>Day pass slip</h2>
      {/* The card's styles, so it prints alone at card size like a member card */}
      <div className="member-card">
        <p className="member-card-gym">{GYM_NAME}</p>
        <img
          className="member-card-qr"
          src={`/api/day-passes/${dayPassId}/qr.svg`}
          alt={`QR code for the day pass for ${validOn}`}
        />
        <p className="member-card-name">
          Day pass, {longDate(validOn)} only, {formatCentavos(amountCentavos)}
        </p>
      </div>
      <p>Good for one entry at the door today. Come back to the desk to go in again.</p>
      <button
        type="button"
        onClick={() => {
          window.print();
        }}
      >
        Print slip
      </button>
    </section>
  );
}
