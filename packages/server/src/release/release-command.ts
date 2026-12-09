// The release commands ops/UPDATE-AND-ROLLBACK.md runs with the services stopped (KTD17, U20).
// npm run release:<command> --workspace @jeyos/server, with JEYOS_DATA_DIR set as the service has it:
//   before   the running release takes the pre-update copy and the before snapshot
//   upgrade  the new release migrates, checks, and compares; it puts the copy back on any problem
//   confirm  after the new release's checks pass, starts each copy's 14 days
//   restore  puts the newest copy back, for a rollback after the upgrade passed
// An entry file: it only starts the program, so the coverage exclude list names it.
import { readConfig } from "../config.ts";
import { GYM_MIGRATIONS, LOCAL_ONLY_MIGRATIONS } from "../db/client.ts";
import { confirmCopies, listCopies, restoreCopy, takePreUpdateCopy } from "./pre-update-copy.ts";
import { THIS_RELEASE } from "./this-release.ts";
import { upgrade } from "./upgrade.ts";

const config = readConfig(process.env);
const migrations = { gym: GYM_MIGRATIONS, localOnly: LOCAL_ONLY_MIGRATIONS };
const command = process.argv[2];

if (command === "before") {
  const folder = await takePreUpdateCopy(config, migrations, THIS_RELEASE.version, new Date());
  console.log(`Copy and before snapshot taken by release ${THIS_RELEASE.version}: ${folder}`);
} else if (command === "upgrade") {
  const result = upgrade(config, migrations, THIS_RELEASE.intendedChanges);
  if (result.upgraded) {
    console.log(
      `UPGRADE PASSED. Release ${THIS_RELEASE.version} can start. Copy: ${result.folder}`,
    );
  } else {
    console.error("UPGRADE FAILED. The copy is back in place. Start the previous release again.");
    for (const problem of result.problems) {
      console.error(`- ${problem}`);
    }
    process.exitCode = 1;
  }
} else if (command === "confirm") {
  const count = confirmCopies(config.updateCopiesDir, new Date());
  console.log(`Confirmed. ${count} copy folder(s) will be deleted in 14 days.`);
} else if (command === "restore") {
  const newest = listCopies(config.updateCopiesDir).at(-1);
  if (newest === undefined) {
    console.error("There is no pre-update copy to restore.");
    process.exitCode = 1;
  } else {
    restoreCopy(config, newest.folder);
    console.log(
      `Restored the copy taken ${newest.record.takenAt} by release ${newest.record.release}.`,
    );
  }
} else {
  console.error("Use one of: before, upgrade, confirm, restore");
  process.exitCode = 1;
}
