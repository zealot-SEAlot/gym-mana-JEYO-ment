// Starts the hosted service: read config, open its own database and the last good copy, fetch the
// newest copy now and every five minutes, and serve the owner's view (KTD13, U17).
import { join } from "node:path";

import { readOnlineConfig } from "./config.ts";
import { openOnlineDatabase } from "./online-db.ts";
import {
  folderStore,
  openLiveCopy,
  publicKeyFrom,
  restoreLatest,
  s3Store,
} from "./restore-latest.ts";
import { createOnlineApp } from "./server.ts";

const config = readOnlineConfig(process.env);
const onlineDb = openOnlineDatabase(join(config.dataDir, "online.db"));
const copy = openLiveCopy(config.dataDir);
const publicKey = publicKeyFrom(config.publicKeyText);
// ponytail: downloads the whole copy every five minutes even when it hasn't changed; compare the
// object's ETag first if the provider charges for the traffic
const store = config.bucket === null ? folderStore(config.publishFolder!) : s3Store(config.bucket);
const refresh = () => restoreLatest(store, publicKey, config.dataDir, copy, onlineDb);

await refresh();
setInterval(() => void refresh(), 5 * 60 * 1000);

createOnlineApp(onlineDb, copy).listen(config.port, () => {
  console.log(`Jeyo's online service listening on port ${config.port}`);
});
