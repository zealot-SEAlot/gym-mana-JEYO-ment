// The member's card (R9, U4 plan step 5): gym name, QR code, and name, at credit-card size
// (85.6 by 54 mm). Printing shows only the card; app.css hides the rest of the page. The QR picture
// comes from the server's guarded route, so the code itself never sits in this page's script.
import { GYM_NAME } from "@jeyos/shared";

/**
 * version changes when the member's code is replaced (U8), so the browser fetches the new QR
 * picture instead of showing the one it already has for the same address.
 */
export function MemberCard({
  memberId,
  name,
  version = 0,
}: {
  memberId: number;
  name: string;
  version?: number;
}) {
  return (
    <section aria-label="Member card">
      <h2>Member card</h2>
      <div className="member-card">
        <p className="member-card-gym">{GYM_NAME}</p>
        <img
          className="member-card-qr"
          src={`/api/members/${memberId}/qr.svg${version === 0 ? "" : `?v=${String(version)}`}`}
          alt={`QR code for ${name}`}
        />
        <p className="member-card-name">{name}</p>
      </div>
      <button
        type="button"
        onClick={() => {
          window.print();
        }}
      >
        Print card
      </button>
    </section>
  );
}
