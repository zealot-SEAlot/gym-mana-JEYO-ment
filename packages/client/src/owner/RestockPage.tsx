// The owner's Stock screen (R26, R63, U10): record a restock, with what the gym paid when the
// owner has it; set a shelf item's count to what is actually on the shelf, with the reason; and
// read the purchase history. Only the owner reaches this screen, and the server refuses these
// requests from staff anyway (R4).
import {
  CORRECTION_REASONS,
  formatCentavos,
  restockSchema,
  stockCorrectionSchema,
} from "@jeyos/shared";
import type { CorrectionReason } from "@jeyos/shared";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api } from "../api.ts";
import type { Catalog, Product } from "../desk/SalePage.tsx";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { Checked, FieldErrors } from "../forms.tsx";

// One row of GET /api/sales/restocks
interface RestockRow {
  id: number;
  name: string;
  quantity: number;
  amountPaidCentavos: number | null;
  manilaDate: string;
  enteredByName: string;
  voided: boolean;
}

const REASON_LABELS: Record<CorrectionReason, string> = {
  breakage: "Breakage",
  spoiled: "Spoiled",
  miscount: "Miscount",
  other: "Other",
};

// A box holding a whole number, sent as a number. An empty box sends NaN, which the schema names
function count(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

export function RestockPage() {
  const [shelf, setShelf] = useState<Product[]>([]);
  const [history, setHistory] = useState<RestockRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const catalog = await api<Catalog>("/sales/catalog", { userStarted: true });
      setShelf(catalog.products.filter((product) => product.kind === "sealed"));
      setHistory(await api<RestockRow[]>("/sales/restocks", { userStarted: true }));
      setLoadError(null);
    } catch (failure) {
      setLoadError(errorMessage(failure));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = useCallback(
    (message: string) => {
      setNotice(message);
      void load();
    },
    [load],
  );

  return (
    <>
      <h1>Stock</h1>
      <p role="status">{notice}</p>
      {loadError !== null && <p role="alert">{loadError}</p>}
      <div className="sections">
        <RestockForm shelf={shelf} onSaved={changed} />
        <CorrectionForm shelf={shelf} onSaved={changed} />
        <section aria-labelledby="stock-history">
          <h2 id="stock-history">Purchase history</h2>
          {history !== null && history.length === 0 && <p>No restocks yet.</p>}
          <ul>
            {history?.map((row) => (
              <li key={row.id}>
                {row.manilaDate}: {row.name} +{row.quantity}
                {row.amountPaidCentavos !== null &&
                  `, paid ${formatCentavos(row.amountPaidCentavos)}`}
                , by {row.enteredByName}
                {row.voided && " (voided)"}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** The shelf items to choose from, for both forms. */
function ProductSelect({
  shelf,
  value,
  onChange,
}: {
  shelf: Product[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label>
      Item
      <select
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        <option value="">Choose an item</option>
        {shelf.map((product) => (
          <option key={product.id} value={product.id}>
            {product.name} ({product.stockCount} in stock)
          </option>
        ))}
      </select>
    </label>
  );
}

// Checks a form, sends it, and calls onSaved with its answer, or shows what went wrong
function useSend<T>(onSaved: (answer: T) => void) {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function send(parsed: Checked, path: string) {
    setFormError(null);
    if (!parsed.success) {
      const fields = fieldErrorsOf(parsed.error.issues);
      setFieldErrors(fields);
      // The item box has no field error of its own
      setFormError(fields.productId === undefined ? null : "Choose an item.");
      return;
    }
    setFieldErrors({});
    try {
      onSaved(await api<T>(path, { method: "POST", body: parsed.data, userStarted: true }));
    } catch (failure) {
      setFormError(
        errorMessage(failure, {
          product_unavailable: "This item is no longer sold. Reload the screen.",
        }),
      );
    }
  }

  return { fieldErrors, formError, send };
}

function RestockForm({ shelf, onSaved }: { shelf: Product[]; onSaved: (message: string) => void }) {
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const { fieldErrors, formError, send } = useSend<{ stockCount: number }>(({ stockCount }) => {
    setQuantity("");
    setAmountPaid("");
    onSaved(`Restocked. ${stockCount} in stock now.`);
  });

  return (
    <form
      aria-labelledby="stock-restock"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void send(
          restockSchema.safeParse({
            productId: Number(productId),
            quantity: count(quantity),
            amountPaid,
          }),
          "/sales/restocks",
        );
      }}
    >
      <h2 id="stock-restock">Record a restock</h2>
      {formError !== null && <p role="alert">{formError}</p>}
      <ProductSelect shelf={shelf} value={productId} onChange={setProductId} />
      <TextField
        label="How many came in"
        name="quantity"
        inputMode="numeric"
        autoComplete="off"
        value={quantity}
        onChange={(event) => {
          setQuantity(event.target.value);
        }}
        errors={fieldErrors.quantity}
      />
      <TextField
        label="Amount paid in pesos (optional)"
        name="amountPaid"
        inputMode="decimal"
        autoComplete="off"
        value={amountPaid}
        onChange={(event) => {
          setAmountPaid(event.target.value);
        }}
        errors={fieldErrors.amountPaid}
      />
      <button type="submit">Record restock</button>
    </form>
  );
}

function CorrectionForm({
  shelf,
  onSaved,
}: {
  shelf: Product[];
  onSaved: (message: string) => void;
}) {
  const [productId, setProductId] = useState("");
  const [countedStock, setCountedStock] = useState("");
  const [reason, setReason] = useState("");
  const { fieldErrors, formError, send } = useSend<{ stockCount: number }>(({ stockCount }) => {
    setCountedStock("");
    onSaved(`Count set to ${stockCount}.`);
  });

  return (
    <form
      aria-labelledby="stock-correct"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void send(
          stockCorrectionSchema.safeParse({
            productId: Number(productId),
            countedStock: count(countedStock),
            reason,
          }),
          "/sales/stock-corrections",
        );
      }}
    >
      <h2 id="stock-correct">Correct a count</h2>
      {formError !== null && <p role="alert">{formError}</p>}
      <ProductSelect shelf={shelf} value={productId} onChange={setProductId} />
      <TextField
        label="Counted on the shelf"
        name="countedStock"
        inputMode="numeric"
        autoComplete="off"
        value={countedStock}
        onChange={(event) => {
          setCountedStock(event.target.value);
        }}
        errors={fieldErrors.countedStock}
      />
      <label>
        Reason
        <select
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        >
          <option value="">Choose a reason</option>
          {CORRECTION_REASONS.map((choice) => (
            <option key={choice} value={choice}>
              {REASON_LABELS[choice]}
            </option>
          ))}
        </select>
      </label>
      {fieldErrors.reason !== undefined && (
        <p className="field-error">{fieldErrors.reason.join(" ")}</p>
      )}
      <button type="submit">Correct count</button>
    </form>
  );
}
