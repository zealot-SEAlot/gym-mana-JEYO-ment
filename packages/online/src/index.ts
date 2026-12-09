// Starts the hosted service: read config, open its own database and the last good copy, fetch the
// newest copy now and every five minutes, send expiry reminders, and serve the views (KTD13, U17,
// U19).
import { join } from "node:path";

import { readOnlineConfig } from "./config.ts";
import { openOnlineDatabase } from "./online-db.ts";
import { emailApiSender, folderSender } from "./reminders/providers.ts";
import { sendReminders } from "./reminders/send.ts";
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

// Expiry reminders (U19) on their own timer, every hour unless set otherwise. Without a sender
// set, none are sent
if (config.reminders === null) {
  console.log("Expiry reminders are off: no email provider or reminder folder is set");
} else {
  const { email, folder, daysBefore, everyMinutes } = config.reminders;
  const sender = email === null ? folderSender(folder!) : emailApiSender(email);
  const remind = () =>
    sendReminders(onlineDb, copy, sender, daysBefore, new Date()).catch((error: unknown) => {
      console.error("The reminder job failed, and runs again at its next time:", error);
    });
  void remind();
  setInterval(() => void remind(), everyMinutes * 60 * 1000);
}

createOnlineApp(onlineDb, copy).listen(config.port, () => {
  console.log(`Jeyo's online service listening on port ${config.port}`);
});
