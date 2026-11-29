// The owner's product list and shake add-ons (R22, R24, U10). Products and add-ons are retired,
// never deleted, so old sale lines keep pointing at them. A new price applies from now on: a sale
// copies the price it was sold at, so old sales keep their totals.
import { addOns, products } from "@jeyos/domain";
import { pesosToCentavos } from "@jeyos/shared";
import type { AddOn, AddProduct, UpdateAddOn, UpdateProduct } from "@jeyos/shared";
import Database from "better-sqlite3";
import { asc, eq } from "drizzle-orm";

import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";

/** What the sale screen shows: every product and add-on not retired, by name (R22, R24). */
export function catalog(gym: GymDatabase) {
  return {
    products: gym
      .select()
      .from(products)
      .where(eq(products.retired, false))
      .orderBy(asc(products.name))
      .all(),
    addOns: gym
      .select()
      .from(addOns)
      .where(eq(addOns.retired, false))
      .orderBy(asc(addOns.name))
      .all(),
  };
}

// products_active_name and add_ons_active_name: two items not retired can't share a name,
// ignoring upper and lower case. The database decides, like plan names (block 3)
function nameTaken<T>(save: () => T): T {
  try {
    return save();
  } catch (error) {
    if (error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new HttpError(409, "name_taken");
    }
    throw error;
  }
}

/** Adds a product. A shelf item starts at 0 in stock, which is the sum of no movements. */
export function addProduct(gym: GymDatabase, form: AddProduct): { id: number } {
  const sealed = form.kind === "sealed";
  return nameTaken(() =>
    gym
      .insert(products)
      .values({
        name: form.name,
        kind: form.kind,
        priceCentavos: pesosToCentavos(form.price),
        stockCount: sealed ? 0 : null,
        lowStockLevel: sealed ? form.lowStockLevel : null,
        takesAddOns: form.takesAddOns,
        needsMember: form.needsMember,
      })
      .returning({ id: products.id })
      .get(),
  );
}

/** Renames, reprices, or retires a product. The kind and the stock count never change here. */
export function updateProduct(gym: GymDatabase, id: number, form: UpdateProduct): void {
  const product = gym
    .select({ kind: products.kind })
    .from(products)
    .where(eq(products.id, id))
    .get();
  if (product === undefined) {
    throw new HttpError(404, "product_not_found");
  }
  if (product.kind === "sealed" && form.lowStockLevel === null) {
    throw new HttpError(400, "invalid_request", {
      fields: { lowStockLevel: ["Enter the count to warn at"] },
    });
  }
  nameTaken(() =>
    gym
      .update(products)
      .set({
        name: form.name,
        priceCentavos: pesosToCentavos(form.price),
        // A menu item has none (products_sealed_or_menu)
        lowStockLevel: product.kind === "sealed" ? form.lowStockLevel : null,
        retired: form.retired,
      })
      .where(eq(products.id, id))
      .run(),
  );
}

/** Adds a shake add-on, like banana or egg. It takes nothing from stock (R25). */
export function addAddOn(gym: GymDatabase, form: AddOn): { id: number } {
  return nameTaken(() =>
    gym
      .insert(addOns)
      .values({ name: form.name, priceCentavos: pesosToCentavos(form.price) })
      .returning({ id: addOns.id })
      .get(),
  );
}

export function updateAddOn(gym: GymDatabase, id: number, form: UpdateAddOn): void {
  const { changes } = nameTaken(() =>
    gym
      .update(addOns)
      .set({ name: form.name, priceCentavos: pesosToCentavos(form.price), retired: form.retired })
      .where(eq(addOns.id, id))
      .run(),
  );
  if (changes === 0) {
    throw new HttpError(404, "add_on_not_found");
  }
}
