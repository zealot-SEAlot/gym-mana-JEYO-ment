// Finishes a restore onto a replacement PC, after Litestream has put gym.db back
// (ops/BACKUP-RESTORE.md). Run with the services stopped and JEYOS_DATA_DIR set:
//   npm run backup:finish-restore --workspace @jeyos/server -- E:\restore-key.env
// The file is the owner's restore key from the USB drive. It downloads the photos and gives
// members who declined the online backup a placeholder to re-enter at the desk.
// An entry file: it only starts the program, so the coverage exclude list names it.
import { readBucketSettings } from "@jeyos/shared";

import { readConfig } from "../config.ts";
import { openGymDatabase, openLocalOnlyDatabase } from "../db/client.ts";
import { folderFor } from "../members/photos.ts";
import { s3Store } from "./object-store.ts";
import { restorePhotos } from "./photo-sync.ts";
import { markDetailsToReenter, REENTER_NAME } from "./restore.ts";

const keyFile = process.argv[2];
if (keyFile === undefined) {
  throw new Error("Give the restore key file, such as E:\\restore-key.env");
}
process.loadEnvFile(keyFile);
const config = readConfig(process.env);
const bucket = readBucketSettings(process.env);
if (bucket === null) {
  throw new Error(`${keyFile} holds no bucket settings`);
}

const gym = openGymDatabase(config.gymDbFile);
const localOnly = openLocalOnlyDatabase(config.localOnlyDbFile);
const marked = markDetailsToReenter(gym, localOnly);
console.log(
  `${String(marked)} member(s) who declined the online backup need their details typed again. Search for "${REENTER_NAME}" on the Members screen.`,
);
const photos = await restorePhotos(s3Store(bucket), folderFor(config.photosDir, true));
console.log(`Downloaded ${String(photos)} photo(s).`);
gym.$client.close();
localOnly.$client.close();
