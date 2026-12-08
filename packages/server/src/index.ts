// Starts the server on the gym PC: read config, open the database, build the app, serve it over HTTPS.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { createApp } from "./app.ts";
import { cloudBackupTick, HEARTBEAT_EVERY_MS } from "./backup/heartbeat.ts";
import { readBucketSettings, s3Store } from "./backup/object-store.ts";
import { syncPhotos } from "./backup/photo-sync.ts";
import { folderStore, loadSigningKey, publish } from "./backup/publish.ts";
import { LITESTREAM_METRICS_URL, replicationCheck } from "./backup/status.ts";
import { readConfig } from "./config.ts";
import { openGymDatabase, openLocalOnlyDatabase } from "./db/client.ts";
import { createHttpsServer } from "./https.ts";
import { demoDatabase } from "./insights/demo-data.ts";
import { folderFor } from "./members/photos.ts";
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

// The published copy for the owner's view from home, every five minutes once the online extras
// are set up (KTD13, U17). A failed upload, like the internet being down, is only logged: the
// hosted service keeps showing the last copy with its "last updated" time (AE9)
const { publishFolder } = config;
if (publishFolder !== null) {
  const signingKey = loadSigningKey(config.publishKeyFile);
  const publishNow = () => {
    publish(db, folderStore(publishFolder), signingKey, new Date()).catch((error: unknown) => {
      console.error("Couldn't publish the copy for the owner's view from home", error);
    });
  };
  publishNow();
  setInterval(publishNow, 5 * 60 * 1000);
}

// Cloud backup (U16, KTD13). The bucket keys live in backup.env in the locked data folder, never
// in the repo or the service settings. Without the file the gym runs as before, with no backup
const backupEnvFile = join(config.dataDir, "backup.env");
if (existsSync(backupEnvFile)) {
  process.loadEnvFile(backupEnvFile);
}
const bucket = readBucketSettings(process.env);
if (bucket !== null) {
  const store = s3Store(bucket);
  const tick = cloudBackupTick(
    db,
    replicationCheck(db, async () => (await fetch(LITESTREAM_METRICS_URL)).text()),
    () => syncPhotos(store, folderFor(config.photosDir, true)),
    console,
  );
  void tick(new Date());
  setInterval(() => void tick(new Date()), HEARTBEAT_EVERY_MS);
}

server.listen(config.port, () => {
  console.log(`Jeyo's server listening on https://localhost:${config.port}/`);
});
