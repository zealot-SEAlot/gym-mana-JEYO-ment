// A walk-in's day-pass request on the door tablet (R65, U24). They pay the gym by GCash or Maya on
// their own phone, type the reference number, and hold the receipt up to the tablet's camera. Their
// phone never joins the gym Wi-Fi (KTD21). Nothing is sold here: staff check the payment first.
import { dayPassRequestSchema, formatCentavos } from "@jeyos/shared";
import type { PaymentMethod } from "@jeyos/shared";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { FormEvent } from "react";

import { api, ApiError } from "../api.ts";
import { errorMessage, fieldErrorsOf, METHOD_WORDS, TextField } from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";

// Someone who walks away leaves no receipt on the screen, and the door goes back to scanning
const IDLE_MS = 2 * 60_000;

export function BuyDayPass({
  onSent,
  onCancel,
  onUnpaired,
}: {
  onSent: (requestId: number) => void;
  onCancel: () => void;
  onUnpaired: () => void;
}) {
  const [priceCentavos, setPriceCentavos] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("gcash");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The owner revoked this tablet (R42, R51), so it needs a new pairing code
  const fail = useEffectEvent((failure: unknown) => {
    if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) {
      onUnpaired();
    } else {
      setError(errorMessage(failure));
    }
  });
  useEffect(() => {
    let ignore = false;
    api<{ priceCentavos: number }>("/approvals/day-passes/price", { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setPriceCentavos(answer.priceCentavos);
        }
      })
      .catch((failure: unknown) => {
        if (!ignore) {
          fail(failure);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  const onIdle = useEffectEvent(onCancel);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        onIdle();
      }, IDLE_MS);
    };
    restart();
    window.addEventListener("pointerdown", restart);
    window.addEventListener("keydown", restart);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", restart);
      window.removeEventListener("keydown", restart);
    };
  }, []);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = dayPassRequestSchema.safeParse({ method, referenceNumber });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    if (photo === null) {
      setError("Take a photo of your receipt first.");
      return;
    }
    const form = new FormData();
    form.set("method", method);
    form.set("referenceNumber", referenceNumber);
    form.set("photo", photo, "receipt.jpg");
    setBusy(true);
    try {
      const { id } = await api<{ id: number }>("/approvals/day-passes", {
        method: "POST",
        body: form,
        userStarted: true,
      });
      onSent(id);
    } catch (failure) {
      if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) {
        onUnpaired();
        return;
      }
      setError(
        errorMessage(failure, {
          reference_on_file:
            "This reference number was already used. Check it against your receipt, or see the front desk.",
          reference_waiting: "This payment is already waiting for the front desk.",
          too_many_tries: "Too many requests from this tablet. Please see the front desk.",
          not_a_photo: "That photo didn't work. Take it again.",
          bad_request: "That photo didn't work. Take it again.",
        }),
      );
      setBusy(false);
    }
  }

  return (
    <section className="door-form">
      <h2>Buy a day pass</h2>
      <p className="door-price">
        {priceCentavos === null ? "Loading the price…" : formatCentavos(priceCentavos)}
      </p>
      <form
        onSubmit={(event) => {
          void send(event);
        }}
      >
        <p>
          Send this amount to the gym&apos;s GCash or Maya account, using the QR code beside the
          tablet. Paying cash? Go to the front desk.
        </p>
        {error !== null && <p role="alert">{error}</p>}
        <fieldset className="choices">
          <legend>I paid with</legend>
          {(["gcash", "maya"] as const).map((wallet) => (
            <label key={wallet}>
              <input
                type="radio"
                name="method"
                checked={method === wallet}
                onChange={() => {
                  setMethod(wallet);
                }}
              />
              <span>{METHOD_WORDS[wallet]}</span>
            </label>
          ))}
        </fieldset>
        <TextField
          label="Reference number on your receipt"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={referenceNumber}
          onChange={(event) => {
            setReferenceNumber(event.target.value);
          }}
          errors={fieldErrors.referenceNumber}
        />
        <ReceiptCamera photo={photo} onPhoto={setPhoto} />
        <button type="submit" disabled={busy || priceCentavos === null}>
          {busy ? "Sending…" : "Send to the front desk"}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </form>
    </section>
  );
}

/** The tablet's camera, frozen on the picture taken until "Take it again". */
function ReceiptCamera({
  photo,
  onPhoto,
}: {
  photo: Blob | null;
  onPhoto: (photo: Blob | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    const video = videoRef.current!;
    let closed = false;
    let stream: MediaStream | null = null;
    const stopCamera = () => {
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
    };
    const start = async () => {
      stream = await navigator.mediaDevices.getUserMedia({
        // Large enough to read the reference number; the camera gives the nearest it can
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      if (closed) {
        stopCamera();
        return;
      }
      video.srcObject = stream;
    };
    start().catch(() => {
      if (!closed) {
        setProblem(true);
      }
    });
    return () => {
      closed = true;
      stopCamera();
    };
  }, []);

  function take() {
    const video = videoRef.current!;
    const canvas = canvasRef.current!;
    // Before the camera's first picture there is nothing to take
    if (video.videoWidth === 0) {
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")!.drawImage(video, 0, 0);
    canvas.toBlob(onPhoto, "image/jpeg", 0.9);
  }

  if (problem) {
    return (
      <p role="alert">The camera didn&apos;t start. Please buy your pass at the front desk.</p>
    );
  }
  return (
    <fieldset>
      <legend>Hold your receipt up to the camera</legend>
      <video
        ref={videoRef}
        className="door-camera"
        aria-label="Camera"
        autoPlay
        muted
        playsInline
        hidden={photo !== null}
      />
      <canvas
        ref={canvasRef}
        className="door-camera"
        role="img"
        aria-label="Your receipt photo"
        hidden={photo === null}
      />
      <button
        type="button"
        onClick={() => {
          if (photo === null) {
            take();
          } else {
            onPhoto(null);
          }
        }}
      >
        {photo === null ? "Take the photo" : "Take it again"}
      </button>
    </fieldset>
  );
}
