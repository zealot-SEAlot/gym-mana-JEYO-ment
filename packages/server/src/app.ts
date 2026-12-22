// The Express app: the JSON API under /api, and the built client pages for everything else (U2).
import { resolve } from "node:path";

import express from "express";
import type { Express } from "express";

import { approvalsRouter } from "./approvals/approvals.routes.ts";
import { requireCsrfToken } from "./auth/csrf.ts";
import { devicesRouter, loadDevice } from "./auth/devices.ts";
import { allow, requireEveryRouteDeclared } from "./auth/guard.ts";
import { setupRouter } from "./auth/setup.ts";
import { loadSession, signInRouter } from "./auth/sign-in.ts";
import { staffRouter } from "./auth/staff.ts";
import { checkInsRouter } from "./checkins/checkin.routes.ts";
import { correctionsRouter } from "./corrections/corrections.routes.ts";
import type { GymDatabase, LocalOnlyDatabase } from "./db/client.ts";
import { deskFeedRouter } from "./events/desk-feed.ts";
import { clockRouter } from "./http/clock-guard.ts";
import { errorHandler, HttpError } from "./http/errors.ts";
import { noStore, securityHeaders } from "./http/security-headers.ts";
import type { InsightSource } from "./insights/insights.service.ts";
import { insightsRouter } from "./insights/insights.routes.ts";
import { memberLoginRouter } from "./members/member-login.ts";
import { membersRouter } from "./members/members.routes.ts";
import { renewalsRouter } from "./membership/renewals.routes.ts";
import { outageRouter } from "./outage/outage.routes.ts";
import { paymentsRouter } from "./payments/payments.routes.ts";
import { plansRouter } from "./plans/plans.routes.ts";
import { systemStatusRouter } from "./release/system-status.ts";
import { reportsRouter } from "./reports/reports.routes.ts";
import { salesRouter } from "./sales/sales.routes.ts";
import { dayPassesRouter } from "./walkins/daypass.routes.ts";

/**
 * Builds the app. clientDir is the folder Vite builds the client into (packages/client/dist), and
 * setupSecretFile is the secret the install steps (ops/INSTALL.md) wrote for owner setup. localOnlyDb is the local-only
 * file for members who declined the online backup (KTD13), and photosDir holds member photos.
 * insightsDemo is the demo database the insights routes read in demo mode (R33); leave it out
 * when demo mode is off.
 */
export function createApp({
  clientDir,
  setupSecretFile,
  db,
  localOnlyDb,
  photosDir,
  dataDir,
  certFile,
  updateCopiesDir,
  insightsDemo,
}: {
  clientDir: string;
  setupSecretFile: string;
  db: GymDatabase;
  localOnlyDb: LocalOnlyDatabase;
  photosDir: string;
  // For the System Status screen: the data folder, the certificate, and the update copies (U20)
  dataDir: string;
  certFile: string;
  updateCopiesDir: string;
  insightsDemo?: InsightSource;
}): Express {
  const app = express();
  const clientRoot = resolve(clientDir);

  // Express names itself in an X-Powered-By header by default, which only helps an attacker
  app.disable("x-powered-by");
  app.use(securityHeaders);

  // Later units mount their routers here. Any /api path no router answered is a JSON not-found,
  // so the desk screens never get the client page back when they expected data
  const api = express.Router();
  api.use(noStore);
  // Reads JSON request bodies up to 100 KB; a broken or larger body becomes a 4xx error
  api.use(express.json());
  // Finds the signed-in account and the paired door tablet, if any, before any router runs
  api.use(loadSession(db));
  api.use(loadDevice(db));
  // Every write from a signed-in browser or a paired tablet must carry its CSRF token
  api.use(requireCsrfToken);
  api.use("/auth", signInRouter(db));
  api.use("/setup", setupRouter(db, setupSecretFile));
  api.use("/staff", staffRouter(db));
  api.use("/devices", devicesRouter(db));
  api.use("/members", membersRouter(db, localOnlyDb, photosDir));
  api.use("/member-login", memberLoginRouter(db, localOnlyDb));
  api.use("/payments", paymentsRouter(db, photosDir));
  api.use("/check-ins", checkInsRouter(db, localOnlyDb, photosDir));
  api.use("/day-passes", dayPassesRouter(db));
  api.use("/approvals", approvalsRouter(db, photosDir));
  api.use("/desk-feed", deskFeedRouter(db, localOnlyDb));
  api.use("/plans", plansRouter(db));
  api.use("/renewals", renewalsRouter(db));
  api.use("/sales", salesRouter(db));
  api.use("/reports", reportsRouter(db, localOnlyDb));
  api.use("/outage", outageRouter(db, localOnlyDb));
  api.use("/corrections", correctionsRouter(db, localOnlyDb));
  api.use(
    "/system-status",
    systemStatusRouter(db, localOnlyDb, { dataDir, certFile, updateCopiesDir }),
  );
  api.use("/insights", insightsRouter(db, localOnlyDb, insightsDemo ?? null));
  api.use("/clock", clockRouter(db));
  api.use(() => {
    throw new HttpError(404, "not_found");
  });
  app.use("/api", api);

  // Files the client build made (scripts, styles, icons)
  app.use(express.static(clientDir));

  // The client switches screens itself, so a reload on /members/42 must still get the client page
  // Anyone: the page itself holds no gym data, and every /api route it calls has its own guard
  app.get("/{*path}", allow("anyone"), (_request, response) => {
    // Given as a name inside root, so a dot-folder above the app (.claude\worktrees) is allowed;
    // sendFile refuses a full path with any dot-folder in it
    response.sendFile("index.html", { root: clientRoot });
  });

  app.use(errorHandler);

  // A route with no allow(...) stops the server here, before it can answer anything (KTD6)
  requireEveryRouteDeclared(app);
  return app;
}
