// The desk's sale screen (R22 to R25, F4, U10). Staff tap item tiles to build the sale, tap a
// shake's add-ons, pick how it was paid, and record it, so a sale takes a few taps and no typing.
// The screen shows the total, but the server works it out again from the prices, so staff can't
// charge a different amount (R4). After a sale, each shelf item's new count and warning show at once.
// With afterOutage, it types in a sale from the power cut's paper log at the paper's time (U13).
import {
  formatCentavos,
  lineTotalCentavos,
  PAYMENT_METHODS,
  paperSaleSchema,
  saleSchema,
  STATUS_WORDS,
  stockWarning,
} from "@jeyos/shared";
import type { MembershipStatus, PaymentMethod } from "@jeyos/shared";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api, ApiError } from "../api.ts";
import {
  BACK_ENTRY_WORDS,
  errorMessage,
  fieldErrorsOf,
  PaperTimeField,
  TextField,
} from "../forms.tsx";
import type { FieldErrors } from "../forms.tsx";
import { ReceiptPhoto } from "./ReceiptPhoto.tsx";

// GET /api/sales/catalog
export interface Product {
  id: number;
  name: string;
  kind: "sealed" | "menu";
  priceCentavos: number;
  stockCount: number | null;
  lowStockLevel: number | null;
  takesAddOns: boolean;
  needsMember: boolean;
}
export interface AddOnItem {
  id: number;
  name: string;
  priceCentavos: number;
}
export interface Catalog {
  products: Product[];
  addOns: AddOnItem[];
}

// One line of the sale being built. key tells two shakes with different add-ons apart
interface Line {
  key: number;
  product: Product;
  quantity: number;
  addOnIds: number[];
  // The member a coaching line is for, picked by name, or null until staff pick one
  member: { id: number; name: string } | null;
}

// One row of GET /api/members?name=, U5's search by name, which also answers each status
interface FoundMember {
  id: number;
  name: string;
  status: MembershipStatus;
}

// POST /api/sales answers with each shelf item's new count and warning, and the payment's id for
// the receipt photo (U23). method is how it was paid, kept here because the form resets to cash
interface Sold {
  paymentId: number;
  method: PaymentMethod;
  totalCentavos: number;
  stock: { productId: number; name: string; stockCount: number; warning: Warning }[];
}

type Warning = "out_of_stock" | "low_stock" | null;

const METHOD_LABELS: Record<PaymentMethod, string> = { cash: "Cash", gcash: "GCash", maya: "Maya" };

/** The words for a shelf item's count, like "Low stock: 5 left" (R23, AE6). */
export function stockText(stockCount: number, warning: Warning): string {
  if (warning === "out_of_stock") {
    return `Out of stock (${stockCount})`;
  }
  return warning === "low_stock" ? `Low stock: ${stockCount} left` : `${stockCount} in stock`;
}

export function SalePage({ afterOutage = false }: { afterOutage?: boolean }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  // The paper log's time, kept for the next sale on the same page of the log
  const [paperTime, setPaperTime] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [sold, setSold] = useState<Sold | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCatalog(await api<Catalog>("/sales/catalog", { userStarted: true }));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A shake gets a line of its own each tap, for its own add-ons; anything else adds one more
  function add(product: Product) {
    const same = lines.find((line) => line.product.id === product.id);
    if (same !== undefined && !product.takesAddOns) {
      change(same.key, { quantity: same.quantity + 1 });
      return;
    }
    setLines([...lines, { key: nextKey, product, quantity: 1, addOnIds: [], member: null }]);
    setNextKey(nextKey + 1);
  }

  function change(key: number, update: Partial<Line>) {
    setLines(lines.map((line) => (line.key === key ? { ...line, ...update } : line)));
  }

  function remove(key: number) {
    setLines(lines.filter((line) => line.key !== key));
  }

  const addOnPrice = new Map(catalog?.addOns.map((addOn) => [addOn.id, addOn.priceCentavos]));
  const total = lines.reduce(
    (sum, line) =>
      sum +
      lineTotalCentavos({
        quantity: line.quantity,
        unitPriceCentavos: line.product.priceCentavos,
        addOnPricesCentavos: line.addOnIds.map((id) => addOnPrice.get(id) ?? 0),
      }),
    0,
  );

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSold(null);
    const parsed = (afterOutage ? paperSaleSchema : saleSchema).safeParse({
      // Only the paper sale's schema reads this; the desk sale's drops it
      occurredAt: paperTime,
      method,
      referenceNumber: method === "cash" ? null : referenceNumber,
      lines: lines.map((line) => ({
        productId: line.product.id,
        quantity: line.quantity,
        addOnIds: line.addOnIds,
        // A coaching line with no member picked sends none, and the server asks for one
        memberId: line.product.needsMember ? (line.member?.id ?? null) : null,
      })),
    });
    if (!parsed.success) {
      const fields = fieldErrorsOf(parsed.error.issues);
      setFieldErrors(fields);
      setError(fields.lines?.join(" ") ?? null);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const answer = await api<Omit<Sold, "method">>(afterOutage ? "/outage/sales" : "/sales", {
        method: "POST",
        body: parsed.data,
        userStarted: true,
      });
      setSold({ ...answer, method });
      setLines([]);
      setMethod("cash");
      setReferenceNumber("");
      void load();
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "invalid_request") {
        setFieldErrors((failure.details as { fields: FieldErrors }).fields);
      }
      setError(
        errorMessage(failure, {
          ...(afterOutage ? BACK_ENTRY_WORDS : {}),
          member_required: "Pick the member for each coaching session.",
          member_not_found: "That member is no longer on file. Pick the member again.",
          product_unavailable: "An item on this sale is no longer sold. Remove it and try again.",
          add_on_unavailable: "An add-on on this sale is no longer sold. Remove it and try again.",
          add_ons_not_allowed: "Only shakes take add-ons.",
          sale_total_zero: "Every item on this sale is free, so there is nothing to record.",
          reference_on_file:
            "This reference number is already on file. Check the receipt, or ask the owner.",
          invalid_request: "Check the boxes marked below.",
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {afterOutage ? <h2>A sale</h2> : <h1>Sell</h1>}
      <div role="status">
        {sold !== null && (
          <>
            <p>Sold for {formatCentavos(sold.totalCentavos)}.</p>
            <ul>
              {sold.stock.map((item) => (
                <li key={item.productId}>
                  {item.name}: {stockText(item.stockCount, item.warning)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {sold !== null && (
        <ReceiptPhoto key={sold.paymentId} paymentId={sold.paymentId} method={sold.method} />
      )}
      {error !== null && <p role="alert">{error}</p>}
      <div className="sections sale">
        <section aria-labelledby="sale-items">
          <h2 id="sale-items">Items</h2>
          {catalog === null ? (
            error === null && <p>Loading items…</p>
          ) : catalog.products.length === 0 ? (
            <p>No items yet. The owner adds them on the Products screen.</p>
          ) : (
            <div className="tiles">
              {catalog.products.map((product) => {
                const { stockCount, lowStockLevel } = product;
                const warning =
                  stockCount !== null && lowStockLevel !== null
                    ? stockWarning(stockCount, lowStockLevel)
                    : null;
                // Name, big price, then the stock line, stacked as in the design. The tile still
                // reads "Energy drink ₱45.00 · 6 in stock": the dot is only hidden on screen
                return (
                  <button
                    key={product.id}
                    type="button"
                    className="tile"
                    onClick={() => {
                      add(product);
                    }}
                  >
                    <strong>{product.name}</strong>{" "}
                    <span className="tile-price">{formatCentavos(product.priceCentavos)}</span>
                    {stockCount !== null && lowStockLevel !== null && (
                      <span className={warning === null ? "tile-stock" : "tile-stock tile-warn"}>
                        <span className="tile-dot"> · </span>
                        {stockText(stockCount, warning)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
        <section aria-labelledby="sale-lines" className="sale-panel">
          <h2 id="sale-lines">This sale</h2>
          <form
            onSubmit={(event) => {
              void record(event);
            }}
          >
            {lines.length === 0 ? (
              <p>Tap an item to add it.</p>
            ) : (
              <ul>
                {lines.map((line) => (
                  <SaleLine
                    key={line.key}
                    line={line}
                    addOns={catalog?.addOns ?? []}
                    onChange={(update) => {
                      change(line.key, update);
                    }}
                    onRemove={() => {
                      remove(line.key);
                    }}
                  />
                ))}
              </ul>
            )}
            <p className="sale-total">
              <strong>Total {formatCentavos(total)}</strong>
            </p>
            <fieldset>
              <legend>Paid by</legend>
              {PAYMENT_METHODS.map((choice) => (
                <label key={choice} className="checkbox">
                  <input
                    type="radio"
                    name="method"
                    checked={method === choice}
                    onChange={() => {
                      setMethod(choice);
                    }}
                  />
                  <span>{METHOD_LABELS[choice]}</span>
                </label>
              ))}
            </fieldset>
            {method !== "cash" && (
              <TextField
                label="Reference number"
                name="referenceNumber"
                autoComplete="off"
                value={referenceNumber}
                onChange={(event) => {
                  setReferenceNumber(event.target.value);
                }}
                errors={fieldErrors.referenceNumber}
              />
            )}
            {afterOutage && (
              <PaperTimeField
                value={paperTime}
                onChange={setPaperTime}
                errors={fieldErrors.occurredAt}
              />
            )}
            <button type="submit" disabled={busy || lines.length === 0}>
              {busy ? "Recording…" : afterOutage ? "Save paper sale" : "Record sale"}
            </button>
          </form>
        </section>
      </div>
    </>
  );
}

function SaleLine({
  line,
  addOns,
  onChange,
  onRemove,
}: {
  line: Line;
  addOns: AddOnItem[];
  onChange: (update: Partial<Line>) => void;
  onRemove: () => void;
}) {
  const { name } = line.product;
  return (
    <li>
      <p>
        {line.quantity} × {name}
      </p>
      <button
        type="button"
        aria-label={`One fewer ${name}`}
        disabled={line.quantity === 1}
        onClick={() => {
          onChange({ quantity: line.quantity - 1 });
        }}
      >
        −
      </button>
      <button
        type="button"
        aria-label={`One more ${name}`}
        onClick={() => {
          onChange({ quantity: line.quantity + 1 });
        }}
      >
        +
      </button>
      <button type="button" onClick={onRemove}>
        Remove {name}
      </button>
      {line.product.takesAddOns && (
        <div role="group" aria-label={`Add-ons for ${name}`}>
          {addOns.map((addOn) => {
            const chosen = line.addOnIds.includes(addOn.id);
            return (
              <button
                key={addOn.id}
                type="button"
                aria-pressed={chosen}
                onClick={() => {
                  onChange({
                    addOnIds: chosen
                      ? line.addOnIds.filter((id) => id !== addOn.id)
                      : [...line.addOnIds, addOn.id],
                  });
                }}
              >
                {addOn.name} {formatCentavos(addOn.priceCentavos)}
              </button>
            );
          })}
        </div>
      )}
      {line.product.needsMember && (
        <MemberPicker
          itemName={name}
          member={line.member}
          onPick={(member) => {
            onChange({ member });
          }}
        />
      )}
    </li>
  );
}

/**
 * Picks the member a coaching line is for (R24) with U5's search by name, so staff never type a
 * number. Each result shows the member's status, so the desk sees an expired member before picking.
 */
function MemberPicker({
  itemName,
  member,
  onPick,
}: {
  itemName: string;
  member: { id: number; name: string } | null;
  onPick: (member: { id: number; name: string } | null) => void;
}) {
  const [name, setName] = useState("");
  const [found, setFound] = useState<FoundMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    setError(null);
    try {
      setFound(
        await api<FoundMember[]>(`/members?name=${encodeURIComponent(name)}`, {
          userStarted: true,
        }),
      );
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  if (member !== null) {
    return (
      <p>
        For {member.name}{" "}
        <button
          type="button"
          onClick={() => {
            onPick(null);
          }}
        >
          Change member for {itemName}
        </button>
      </p>
    );
  }
  return (
    <div role="search" aria-label={`Member for ${itemName}`}>
      <TextField
        label={`Member name for ${itemName}`}
        name="memberName"
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        // Enter searches here, instead of recording the sale this box sits inside
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void search();
          }
        }}
      />
      <button
        type="button"
        onClick={() => {
          void search();
        }}
      >
        Find member for {itemName}
      </button>
      {error !== null && <p role="alert">{error}</p>}
      {found !== null &&
        (found.length === 0 ? (
          <p>No member has that name.</p>
        ) : (
          <ul aria-label={`Members found for ${itemName}`}>
            {found.map((result) => (
              <li key={result.id}>
                <button
                  type="button"
                  onClick={() => {
                    onPick({ id: result.id, name: result.name });
                  }}
                >
                  {result.name} · {STATUS_WORDS[result.status]}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
