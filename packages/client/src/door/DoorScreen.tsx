// What a paired door tablet shows (R42, R65, U24): the scan screen, and a way to ask for a day pass.
// While a request waits for the desk the tablet goes back to scanning, so members can still get in,
// and it asks the server for the answer every few seconds. The answer then takes over the screen.
import type { RequestAnswer } from "@jeyos/shared";
import { useEffect, useEffectEvent, useState } from "react";

import { api, ApiError } from "../api.ts";
import { longDate } from "../forms.tsx";
import { BuyDayPass } from "./BuyDayPass.tsx";
import { ScanPage } from "./ScanPage.tsx";

const ASK_EVERY_MS = 3000;
// Then back to scanning, so the next person never sees this walk-in's pass
const SHOW_ANSWER_MS = 60_000;
// Survives a reload of the page, so the walk-in still gets the pass they paid for
const STORED = "day-pass-request";

export function DoorScreen({ onUnpaired }: { onUnpaired: () => void }) {
  const [buying, setBuying] = useState(false);
  const [requestId, setRequestId] = useState(() => sessionStorage.getItem(STORED));
  const [answer, setAnswer] = useState<RequestAnswer | null>(null);

  function finish() {
    sessionStorage.removeItem(STORED);
    setRequestId(null);
    setAnswer(null);
  }

  const ask = useEffectEvent(async (id: string) => {
    try {
      const heard = await api<RequestAnswer>(`/approvals/day-passes/${id}`, { userStarted: false });
      if (heard.status !== "waiting") {
        setAnswer(heard);
      }
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        onUnpaired();
      } else if (error instanceof ApiError && error.status === 404) {
        // The tablet was paired again since, so the request isn't its own any more
        finish();
      }
      // Anything else, like the Wi-Fi dropping: ask again next time
    }
  });

  const waiting = requestId !== null && answer === null;
  useEffect(() => {
    if (!waiting) {
      return;
    }
    const timer = setInterval(() => void ask(requestId), ASK_EVERY_MS);
    return () => {
      clearInterval(timer);
    };
  }, [waiting, requestId]);

  const onTimeUp = useEffectEvent(finish);
  useEffect(() => {
    if (answer === null) {
      return;
    }
    const timer = setTimeout(() => {
      onTimeUp();
    }, SHOW_ANSWER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [answer]);

  if (requestId !== null && answer !== null) {
    return <Answer requestId={requestId} answer={answer} onDone={finish} />;
  }
  if (buying) {
    return (
      <BuyDayPass
        onSent={(id) => {
          sessionStorage.setItem(STORED, String(id));
          setRequestId(String(id));
          setBuying(false);
        }}
        onCancel={() => {
          setBuying(false);
        }}
        onUnpaired={onUnpaired}
      />
    );
  }
  return (
    <>
      <ScanPage onUnpaired={onUnpaired} />
      {waiting ? (
        <p role="status" className="door-waiting">
          Day pass requested. Stay near the tablet: the front desk is checking the payment.
        </p>
      ) : (
        <button
          type="button"
          className="door-buy"
          onClick={() => {
            setBuying(true);
          }}
        >
          Buy a day pass with GCash or Maya
        </button>
      )}
    </>
  );
}

function Answer({
  requestId,
  answer,
  onDone,
}: {
  requestId: string;
  answer: RequestAnswer;
  onDone: () => void;
}) {
  return (
    <section className="door-answer">
      {answer.status === "approved" ? (
        <>
          <h2>Your day pass</h2>
          <img
            className="door-pass"
            src={`/api/approvals/day-passes/${requestId}/qr.svg`}
            alt="QR code for your day pass"
          />
          <p>
            Take a photo of this code, then tap Done and scan it here to go in. Good for one entry
            on {answer.validOn === null ? "the day you bought it" : longDate(answer.validOn)}.
          </p>
        </>
      ) : (
        <>
          <h2>Please see the front desk</h2>
          <p>
            {answer.status === "rejected"
              ? `The desk couldn't approve your day pass: ${answer.rejectionReason ?? ""}`
              : "The desk didn't answer in time, so there is no day pass yet. Show them your receipt."}
          </p>
        </>
      )}
      <button type="button" className="primary" onClick={onDone}>
        Done
      </button>
    </section>
  );
}
