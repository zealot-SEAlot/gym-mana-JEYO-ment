// Starts the server on the gym PC: read config, open the database, build the app, serve it over HTTPS.
import { createApp } from "./app.ts";
import { folderStore, loadSigningKey, publish } from "./backup/publish.ts";
import { readConfig } from "./config.ts";
import { openGymDatabase, openLocalOnlyDatabase } from "./db/client.ts";
import { createHttpsServer } from "./https.ts";
import { demoDatabase } from "./insights/demo-data.ts";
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

server.listen(config.port, () => {
  console.log(`Jeyo's server listening on https://localhost:${config.port}/`);
});
