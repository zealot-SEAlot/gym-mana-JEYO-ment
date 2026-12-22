// Starts the server on the gym PC: read config, open the database, build the app, serve it over HTTPS.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { readBucketSettings } from "@jeyos/shared";

import { createApp } from "./app.ts";
import { expireRequests } from "./approvals/approvals.service.ts";
import { cloudBackupTick, HEARTBEAT_EVERY_MS } from "./backup/heartbeat.ts";
import { folderStore, s3Store } from "./backup/object-store.ts";
import { syncPhotos } from "./backup/photo-sync.ts";
import { loadSigningKey, publish } from "./backup/publish.ts";
import { LITESTREAM_METRICS_URL, replicationCheck } from "./backup/status.ts";
import { readConfig } from "./config.ts";
import { openGymDatabase, openLocalOnlyDatabase } from "./db/client.ts";
import { notifyDeskFeeds } from "./events/desk-feed.ts";
import { createHttpsServer } from "./https.ts";
import { demoDatabase } from "./insights/demo-data.ts";
import { folderFor } from "./members/photos.ts";
import { deleteExpiredReceipts } from "./payments/receipts.ts";
import { removeExpiredCopies } from "./release/pre-update-copy.ts";

const config = readConfig(process.env);
// The gym database lives in the data folder, never in the repo
const db = openGymDatabase(config.gymDbFile);
// Next to it, the file Litestream never copies (KTD13). U16 points Litestream at gym.db only
const localOnlyDb = openLocalOnlyDatabase(config.localOnlyDbFile);
// In demo mode the insights routes read sample history built in memory, never the gym's (R33)
const insightsDemo = config.insightsDemoMode ? demoDatabase(new Date()) : undefined;
const server = createHttpsServer(createApp({ ...config, db, localOnlyDb, insightsDemo }), config);

// Pre-update copies hold member data, erased members' too, so each goes 14 days after its
// release is confirmed (KTD17, R62). Checked at start and every hour, since the PC runs for weeks
const removeOldCopies = () => {
  for (const folder of removeExpiredCopies(config.updateCopiesDir, new Date())) {
    console.log(`Deleted the pre-update copy ${folder}, 14 days after its release was confirmed`);
  }
};
removeOldCopies();
setInterval(removeOldCopies, 60 * 60 * 1000);

// Receipt photos show a customer's name and phone number, so each goes once it passes the
// retention setting (R64). A file Windows has locked must not stop the server: the next run
// deletes it
const removeOldReceipts = () => {
  try {
    const deleted = deleteExpiredReceipts(db, config.photosDir, new Date());
    if (deleted > 0) {
      console.log(`Deleted ${deleted} receipt photos past the retention setting or left unused`);
    }
  } catch (error) {
    console.error("Couldn't delete old receipt photos; trying again in an hour", error);
  }
};
removeOldReceipts();
setInterval(removeOldReceipts, 60 * 60 * 1000);

// A day-pass request nobody answered expires after 15 minutes (AE18), and leaves every desk's list
setInterval(() => {
  if (expireRequests(db, new Date()) > 0) {
    notifyDeskFeeds();
  }
}, 60 * 1000);

// The online extras (KTD13). The bucket keys live in backup.env in the locked data folder, never
// in the repo or the service settings. Without the file the gym runs as before
const backupEnvFile = join(config.dataDir, "backup.env");
if (existsSync(backupEnvFile)) {
  process.loadEnvFile(backupEnvFile);
}
const bucket = readBucketSettings(process.env);
const bucketStore = bucket === null ? null : s3Store(bucket);
// Cloud backup (U16): the heartbeat, Litestream's upload check, and the photo mirror
const backupStep =
  bucketStore === null
    ? null
    : cloudBackupTick(
        db,
        replicationCheck(db, async () => (await fetch(LITESTREAM_METRICS_URL)).text()),
        () => syncPhotos(bucketStore, folderFor(config.photosDir, true)),
        console,
      );
// The published copy for the owner's view from home (U17) goes to the bucket's publish/ folder,
// or, for trying it out without a bucket, to JEYOS_PUBLISH_FOLDER
const publishStore =
  bucketStore ?? (config.publishFolder === null ? null : folderStore(config.publishFolder));
const signingKey = publishStore === null ? null : loadSigningKey(config.publishKeyFile);

// Every five minutes, the heartbeat first, so the published copy carries the same time. A failed
// upload, like the internet being down, is only logged: the hosted service keeps showing the last
// copy with its "last updated" time (AE9), and the next run tries again
const everyFiveMinutes = async (now: Date) => {
  await backupStep?.(now);
  if (publishStore !== null && signingKey !== null) {
    await publish(db, publishStore, signingKey, now).catch((error: unknown) => {
      console.error("Couldn't publish the copy for the owner's view from home", error);
    });
  }
};
if (backupStep !== null || publishStore !== null) {
  void everyFiveMinutes(new Date());
  setInterval(() => void everyFiveMinutes(new Date()), HEARTBEAT_EVERY_MS);
}

server.listen(config.port, () => {
  console.log(`Jeyo's server listening on https://localhost:${config.port}/`);
});
