// The owner's Products screen (R22, R24, U10): the items the sale screen shows, with their prices
// and low-stock levels, and the shake add-ons. Items are retired, never deleted, so old sales keep
// pointing at them. A new price applies from now on; old sales keep the price they were sold at.
// Only the owner reaches this screen, and the server refuses these requests from staff anyway (R4).
import {
  addOnSchema,
  addProductSchema,
  formatCentavos,
  updateAddOnSchema,
  updateProductSchema,
} from "@jeyos/shared";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api } from "../api.ts";
import type { AddOnItem, Catalog, Product } from "../desk/SalePage.tsx";
import { errorMessage, fieldErrorsOf, TextField } from "../forms.tsx";
import type { Checked, FieldErrors } from "../forms.tsx";

// The answers every form on this screen may meet
const WORDS = {
  name_taken: "Another item already has this name. Pick another.",
  product_not_found: "This item is gone. Reload the screen.",
  add_on_not_found: "This add-on is gone. Reload the screen.",
};

/** Whole centavos as the pesos to put in a price box: 4550 as "45.50". No decimal math (KTD7). */
export function pesosText(centavos: number): string {
  return `${Math.trunc(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}

// A box holding a whole number, sent as a number. An empty box sends NaN, which the schema names
function count(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

/**
 * Checks a form with its schema, sends it, and returns null when saved, or the field errors and
 * the sentence to show. Every form on this screen shares it.
 */
async function save(
  parsed: Checked,
  path: string,
  method: "POST" | "PATCH",
): Promise<{ fields: FieldErrors; error: string | null } | null> {
  if (!parsed.success) {
    return { fields: fieldErrorsOf(parsed.error.issues), error: null };
  }
  try {
    await api(path, { method, body: parsed.data, userStarted: true });
    return null;
  } catch (failure) {
    return { fields: {}, error: errorMessage(failure, WORDS) };
  }
}

export function ProductsPage() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setCatalog(await api<Catalog>("/sales/catalog", { userStarted: true }));
      setLoadError(null);
    } catch (failure) {
      setLoadError(errorMessage(failure));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // After any change, say what happened and read the list again, so it matches the database
  const changed = useCallback(
    (message: string) => {
      setNotice(message);
      void load();
    },
    [load],
  );

  return (
    <>
      <h1>Products</h1>
      <p role="status">{notice}</p>
      {loadError !== null && <p role="alert">{loadError}</p>}
      <div className="sections">
        <section aria-labelledby="products-items">
          <h2 id="products-items">Items</h2>
          <ul>
            {catalog?.products.map((product) => (
              <ProductRow key={product.id} product={product} onChanged={changed} />
            ))}
          </ul>
          <AddProductForm onAdded={changed} />
        </section>
        <section aria-labelledby="products-add-ons">
          <h2 id="products-add-ons">Shake add-ons</h2>
          <ul>
            {catalog?.addOns.map((addOn) => (
              <AddOnRow key={addOn.id} addOn={addOn} onChanged={changed} />
            ))}
          </ul>
          <AddOnForm onAdded={changed} />
        </section>
      </div>
    </>
  );
}

function AddProductForm({ onAdded }: { onAdded: (message: string) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"sealed" | "menu">("sealed");
  const [price, setPrice] = useState("");
  const [lowStockLevel, setLowStockLevel] = useState("");
  const [takesAddOns, setTakesAddOns] = useState(false);
  const [needsMember, setNeedsMember] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sealed = kind === "sealed";
    const failed = await save(
      addProductSchema.safeParse({
        name,
        kind,
        price,
        lowStockLevel: sealed ? count(lowStockLevel) : null,
        takesAddOns: !sealed && takesAddOns,
        needsMember: !sealed && needsMember,
      }),
      "/sales/products",
      "POST",
    );
    setFieldErrors(failed?.fields ?? {});
    setFormError(failed?.error ?? null);
    if (failed === null) {
      setName("");
      setPrice("");
      setLowStockLevel("");
      onAdded(
        sealed
          ? `Added ${name.trim()}, with 0 in stock. Record a restock to add the first ones.`
          : `Added ${name.trim()}.`,
      );
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void add(event);
      }}
    >
      <h3>Add an item</h3>
      {formError !== null && <p role="alert">{formError}</p>}
      <TextField
        label="Name"
        name="name"
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        errors={fieldErrors.name}
      />
      <label>
        Kind
        <select
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as "sealed" | "menu");
          }}
        >
          <option value="sealed">Shelf item with a stock count</option>
          <option value="menu">Menu item, like a shake or coaching</option>
        </select>
      </label>
      {fieldErrors.kind !== undefined && (
        <p className="field-error">{fieldErrors.kind.join(" ")}</p>
      )}
      <TextField
        label="Price in pesos"
        name="price"
        inputMode="decimal"
        autoComplete="off"
        value={price}
        onChange={(event) => {
          setPrice(event.target.value);
        }}
        errors={fieldErrors.price}
      />
      {kind === "sealed" ? (
        <TextField
          label="Warn when stock is at or under"
          name="lowStockLevel"
          inputMode="numeric"
          autoComplete="off"
          value={lowStockLevel}
          onChange={(event) => {
            setLowStockLevel(event.target.value);
          }}
          errors={fieldErrors.lowStockLevel}
        />
      ) : (
        <>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={takesAddOns}
              onChange={(event) => {
                setTakesAddOns(event.target.checked);
              }}
            />
            <span>Takes add-ons, like a shake</span>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={needsMember}
              onChange={(event) => {
                setNeedsMember(event.target.checked);
              }}
            />
            <span>Names the member it is for, like coaching</span>
          </label>
        </>
      )}
      <button type="submit">Add item</button>
    </form>
  );
}

function ProductRow({
  product,
  onChanged,
}: {
  product: Product;
  onChanged: (message: string) => void;
}) {
  const sealed = product.kind === "sealed";
  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(() => pesosText(product.priceCentavos));
  const [lowStockLevel, setLowStockLevel] = useState(() => String(product.lowStockLevel ?? ""));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [rowError, setRowError] = useState<string | null>(null);

  async function update(retired: boolean, message: string) {
    const failed = await save(
      updateProductSchema.safeParse({
        name,
        price,
        lowStockLevel: sealed ? count(lowStockLevel) : null,
        retired,
      }),
      `/sales/products/${product.id}`,
      "PATCH",
    );
    setFieldErrors(failed?.fields ?? {});
    setRowError(failed?.error ?? null);
    if (failed === null) {
      onChanged(message);
    }
  }

  return (
    <li>
      <p>
        <strong>{product.name}</strong> · {formatCentavos(product.priceCentavos)}
        {sealed && ` · ${product.stockCount} in stock, warns at ${product.lowStockLevel}`}
      </p>
      {rowError !== null && <p role="alert">{rowError}</p>}
      {/* Closed until the owner opens it, so a long list stays short on a phone (KTD20) */}
      <details>
        <summary>Change {product.name}</summary>
        <form
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void update(false, `Saved ${name.trim()}. Earlier sales keep their prices.`);
          }}
        >
          <TextField
            label="Name"
            name="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            errors={fieldErrors.name}
          />
          <TextField
            label="Price in pesos"
            name="price"
            inputMode="decimal"
            value={price}
            onChange={(event) => {
              setPrice(event.target.value);
            }}
            errors={fieldErrors.price}
          />
          {sealed && (
            <TextField
              label="Warn when stock is at or under"
              name="lowStockLevel"
              inputMode="numeric"
              value={lowStockLevel}
              onChange={(event) => {
                setLowStockLevel(event.target.value);
              }}
              errors={fieldErrors.lowStockLevel}
            />
          )}
          <button type="submit">Save {product.name}</button>
        </form>
        <button
          type="button"
          onClick={() => {
            void update(true, `Retired ${product.name}. It no longer shows on the sale screen.`);
          }}
        >
          Retire {product.name}
        </button>
      </details>
    </li>
  );
}

function AddOnForm({ onAdded }: { onAdded: (message: string) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failed = await save(addOnSchema.safeParse({ name, price }), "/sales/add-ons", "POST");
    setFieldErrors(failed?.fields ?? {});
    setFormError(failed?.error ?? null);
    if (failed === null) {
      setName("");
      setPrice("");
      onAdded(`Added ${name.trim()}.`);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void add(event);
      }}
    >
      <h3>Add an add-on</h3>
      {formError !== null && <p role="alert">{formError}</p>}
      <TextField
        label="Add-on name"
        name="name"
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        errors={fieldErrors.name}
      />
      <TextField
        label="Add-on price in pesos"
        name="price"
        inputMode="decimal"
        autoComplete="off"
        value={price}
        onChange={(event) => {
          setPrice(event.target.value);
        }}
        errors={fieldErrors.price}
      />
      <button type="submit">Add add-on</button>
    </form>
  );
}

function AddOnRow({
  addOn,
  onChanged,
}: {
  addOn: AddOnItem;
  onChanged: (message: string) => void;
}) {
  const [price, setPrice] = useState(() => pesosText(addOn.priceCentavos));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [rowError, setRowError] = useState<string | null>(null);

  async function update(retired: boolean, message: string) {
    const failed = await save(
      updateAddOnSchema.safeParse({ name: addOn.name, price, retired }),
      `/sales/add-ons/${addOn.id}`,
      "PATCH",
    );
    setFieldErrors(failed?.fields ?? {});
    setRowError(failed?.error ?? null);
    if (failed === null) {
      onChanged(message);
    }
  }

  return (
    <li>
      <p>
        <strong>{addOn.name}</strong> · {formatCentavos(addOn.priceCentavos)}
      </p>
      {rowError !== null && <p role="alert">{rowError}</p>}
      <details>
        <summary>Change {addOn.name}</summary>
        <form
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void update(false, `Saved ${addOn.name}.`);
          }}
        >
          <TextField
            label={`Price of ${addOn.name} in pesos`}
            name="price"
            inputMode="decimal"
            value={price}
            onChange={(event) => {
              setPrice(event.target.value);
            }}
            errors={fieldErrors.price}
          />
          <button type="submit">Save {addOn.name}</button>
        </form>
        <button
          type="button"
          onClick={() => {
            void update(true, `Retired ${addOn.name}.`);
          }}
        >
          Retire {addOn.name}
        </button>
      </details>
    </li>
  );
}
