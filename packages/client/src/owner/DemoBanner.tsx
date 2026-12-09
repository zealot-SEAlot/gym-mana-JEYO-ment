// The demo-mode banner across the top of every owner screen (R33, U15). While demo mode is on,
// the insights screen shows sample history, so the owner, or a class watching a presentation,
// can't take it for the gym's records. Staff never see it: no staff screen shows demo data.
import { useEffect, useState } from "react";

import { api } from "../api.ts";

export function DemoBanner() {
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    let ignore = false;
    // Not started by the owner, so it never keeps an idle session alive (R52). If the gym PC
    // can't be reached, the screen the owner opened says so
    api<{ demo: boolean }>("/insights/demo-mode", { userStarted: false })
      .then((answer) => {
        if (!ignore) {
          setDemo(answer.demo);
        }
      })
      .catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, []);

  return demo ? (
    <p role="note" className="demo-banner">
      Demo mode: Insights show sample history, not the gym's records. Door scans, sales, and every
      other screen use the real records.
    </p>
  ) : null;
}
