// "Enter from the paper log" (R46, R48, F6, U13): after a power cut, staff type in each line of
// the paper log at the time written on it. Each kind of record opens its own desk screen in its
// paper log mode (afterOutage), which sends it to /api/outage with that time, so the server's
// owning service dates it and checks the R48 window, not this screen (KTD19). The kind and the
// member being renewed are in the address (?kind=renewal&member=12), so the Renew link works.
import { useSearchParams } from "react-router";

import { CheckInByName } from "./CheckInByName.tsx";
import { RenewPage } from "./RenewPage.tsx";
import { SalePage } from "./SalePage.tsx";
import { SellDayPass } from "./SellDayPass.tsx";

// What a line of the paper log can be. A renewal starts from the member search, so it is with
// the visits
const KINDS = {
  member: "A member's visit or renewal",
  dayPass: "A walk-in's day pass",
  sale: "A sale",
} as const;

type Kind = keyof typeof KINDS;

export function BackEntryPage() {
  const [params, setParams] = useSearchParams();
  const kindParam = params.get("kind");
  const kind: Kind | "renewal" =
    kindParam === "renewal" || (kindParam !== null && kindParam in KINDS)
      ? (kindParam as Kind | "renewal")
      : "member";

  return (
    <>
      <h1>Enter from the paper log</h1>
      <p>
        Type in each line of the paper log at the time written on it, not the time now. Staff can
        enter the last 24 hours; older lines need the owner. The daily report marks every line
        entered here, and lists any the system refused.
      </p>
      <fieldset>
        <legend>What is on this line?</legend>
        {(Object.keys(KINDS) as Kind[]).map((choice) => (
          <label key={choice} className="checkbox">
            <input
              type="radio"
              name="kind"
              checked={kind === choice || (kind === "renewal" && choice === "member")}
              onChange={() => {
                setParams({ kind: choice });
              }}
            />
            <span>{KINDS[choice]}</span>
          </label>
        ))}
      </fieldset>
      {kind === "member" && <CheckInByName afterOutage />}
      {kind === "renewal" && <RenewPage afterOutage />}
      {kind === "dayPass" && <SellDayPass afterOutage />}
      {kind === "sale" && <SalePage afterOutage />}
    </>
  );
}
