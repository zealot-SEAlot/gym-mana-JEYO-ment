// The sale, product, and stock routes (R22 to R26, R63, U10), mounted at /api/sales. Owner and
// staff ring up sales; the product list, restocks, and stock corrections are the owner's alone
// (R4). Voids and back-entries have no route here: the owner's corrections screen (U12) and the
// outage screens (U13) call voidSale, voidRestock, recordSale, and recordRestock directly.
import {
  addOnSchema,
  addProductSchema,
  restockSchema,
  saleSchema,
  stockCorrectionSchema,
  updateAddOnSchema,
  updateProductSchema,
} from "@jeyos/shared";
import type {
  AddOn,
  AddProduct,
  Restock,
  Sale,
  StockCorrection,
  UpdateAddOn,
  UpdateProduct,
} from "@jeyos/shared";
import express from "express";
import type { Request, Router } from "express";

import { allow } from "../auth/guard.ts";
import { signedInAs } from "../auth/sign-in.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { validateBody } from "../http/validate.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { correctStock, recordRestock, restockHistory } from "../stock/restock.service.ts";
import { addAddOn, addProduct, catalog, updateAddOn, updateProduct } from "./products.service.ts";
import { recordSale } from "./sales.service.ts";

// The :id in the path, or a 404 for anything that isn't a whole number
function idFrom(request: Request, notFound: string): number {
  const id = Number(request.params.id);
  if (!Number.isSafeInteger(id)) {
    throw new HttpError(404, notFound);
  }
  return id;
}

/**
 * POST / (a sale), GET /catalog, POST /products, PATCH /products/:id, POST /add-ons,
 * PATCH /add-ons/:id, GET /restocks, POST /restocks, and POST /stock-corrections.
 */
export function salesRouter(gym: GymDatabase): Router {
  const router = express.Router();

  // The sale screen's item tiles (R22, R24)
  router.get("/catalog", allow("owner", "staff"), (_request, response) => {
    response.json(catalog(gym));
  });

  // A sale as it happens at the desk (F4). The answer carries each shelf item's new count and
  // warning, so the screen shows them at once (R23, AE6)
  router.post("/", allow("owner", "staff"), validateBody(saleSchema), (request, response) => {
    // allow() above has already refused a request with no signed-in account
    const context = normalEntry(signedInAs(request)!, new Date());
    response.status(201).json(recordSale(gym, context, request.body as Sale));
  });

  router.post("/products", allow("owner"), validateBody(addProductSchema), (request, response) => {
    response.status(201).json(addProduct(gym, request.body as AddProduct));
  });

  router.patch(
    "/products/:id",
    allow("owner"),
    validateBody(updateProductSchema),
    (request, response) => {
      updateProduct(gym, idFrom(request, "product_not_found"), request.body as UpdateProduct);
      response.status(204).end();
    },
  );

  router.post("/add-ons", allow("owner"), validateBody(addOnSchema), (request, response) => {
    response.status(201).json(addAddOn(gym, request.body as AddOn));
  });

  router.patch(
    "/add-ons/:id",
    allow("owner"),
    validateBody(updateAddOnSchema),
    (request, response) => {
      updateAddOn(gym, idFrom(request, "add_on_not_found"), request.body as UpdateAddOn);
      response.status(204).end();
    },
  );

  // The purchase history (R26). What the gym paid suppliers is the owner's business
  router.get("/restocks", allow("owner"), (_request, response) => {
    response.json(restockHistory(gym));
  });

  router.post("/restocks", allow("owner"), validateBody(restockSchema), (request, response) => {
    const context = normalEntry(signedInAs(request)!, new Date());
    response.status(201).json(recordRestock(gym, context, request.body as Restock));
  });

  // Setting a count to what is on the shelf (R63). Owner only, so staff can't hide a missing item
  router.post(
    "/stock-corrections",
    allow("owner"),
    validateBody(stockCorrectionSchema),
    (request, response) => {
      response.json(
        correctStock(gym, signedInAs(request)!, new Date(), request.body as StockCorrection),
      );
    },
  );

  return router;
}
