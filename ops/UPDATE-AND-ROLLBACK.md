# Updating the gym app, and going back

This guide installs a new release of Jeyo's gym app on the gym PC, and brings the previous release back if something goes wrong. Two people do it: the release lead types the commands, and a second student checks each step. It takes about an hour.

Always update **after closing**. The app is stopped while you work, and going back to the previous release later loses anything entered since the update.

## Words used in this guide

| Word | What it means here |
|---|---|
| Release | One version of the app, such as `0.2.0`. The System Status screen shows which one is running |
| Release folder | The folder a release is installed in. Each release gets its own, side by side, such as `C:\Program Files\Jeyos\0.2.0` |
| Running release | The release the app is using now. The first install is in `C:\Program Files\Jeyos\app` |
| Pre-update copy | A copy of the database, the local-only file, and the member photos, taken just before the update. It is the way back |
| Snapshot | Every member's expiry date and the last 90 days of daily report totals, written down by the app before and after the update |
| Intended changes | The changes to expiry dates or report totals a release makes on purpose. Most releases have none |
| Schema version | A number that goes up each time a release changes the database's tables. The app refuses to start on a database a newer release changed |

## How an update works

1. The app stops.
2. The **running** release takes the pre-update copy and the before snapshot.
3. The **new** release changes the database's tables, checks the database, and takes the after snapshot.
4. If a check fails, or the snapshots differ in a way the release does not list, the new release puts the copy back by itself. You start the running release again, and nothing is lost.
5. If everything matches, you start the new release and check the System Status screen.

The copy stays in the data folder, in `C:\JeyosData\update-copies`, named with the date and time. It holds member data, so the app deletes it 14 days after you confirm the release. Never copy it anywhere else.

## Before update day

The team does this in the release's pull request:

1. Open `packages/server/src/release/this-release.ts`.
2. Set `version` to the new release's number, such as `0.2.0`.
3. Empty `intendedChanges`. Then add one entry for each expiry date or report total the release changes on purpose, with its value before and after and the reason. Leave it empty if the release changes none.
4. After the pull request is merged, tag it with the version, such as `v0.2.0`.

## Part 1. Prepare

1. After closing, check that nobody is using the app on the desk, the phones, or the door tablet.
2. Sign in as the owner, open **System status**, and write down the member totals and the app version.
3. On the gym PC, open PowerShell as administrator: click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**.
4. Find the running release's folder. This prints it, followed by `\packages\server`:

   ```powershell
   & "C:\Program Files\nssm\nssm.exe" get JeyosGym AppDirectory
   ```

5. Type these names. Change the folders and the version to match: `$old` is the folder from step 4 without `\packages\server`, and `$new` is the new release's folder:

   ```powershell
   $nssm = "C:\Program Files\nssm\nssm.exe"
   $old = "C:\Program Files\Jeyos\app"
   $new = "C:\Program Files\Jeyos\0.2.0"
   $version = "v0.2.0"
   $env:JEYOS_DATA_DIR = "C:\JeyosData"
   ```

6. Download the new release into its own folder:

   ```powershell
   git clone --branch $version https://github.com/zealot-SEAlot/gym-mana-JEYO-ment.git $new
   ```

7. Go into it:

   ```powershell
   Set-Location $new
   ```

8. Install exactly what it needs. This takes a few minutes:

   ```powershell
   npm ci
   ```

9. Build its screens:

   ```powershell
   npm run build
   ```

## Part 2. Stop the app and take the copy

1. Stop the app:

   ```powershell
   Stop-Service JeyosGym
   ```

2. Check that it stopped. `Status` must say `Stopped`:

   ```powershell
   Get-Service JeyosGym
   ```

3. If the cloud backup is set up (`BACKUP-RESTORE.md`), stop it too, so it copies nothing while the database changes:

   ```powershell
   Stop-Service JeyosBackup
   ```
4. Go into the **running** release's folder:

   ```powershell
   Set-Location $old
   ```

5. Take the copy and the before snapshot. It prints the copy's folder. Write the folder's name down:

   ```powershell
   npm run release:before --workspace @jeyos/server
   ```

6. If it says the schema version doesn't match this release's, you are in the wrong folder. Check `$old` against Part 1, step 4, and try again.

## Part 3. Upgrade

1. Go into the **new** release's folder:

   ```powershell
   Set-Location $new
   ```

2. Run the upgrade:

   ```powershell
   npm run release:upgrade --workspace @jeyos/server
   ```

3. If it prints `UPGRADE PASSED`, go on to Part 4.
4. If it prints `UPGRADE FAILED`, the copy is already back in place. Go to [If the upgrade fails](#if-the-upgrade-fails).

## Part 4. Start the new release

1. Point the service at the new release:

   ```powershell
   & $nssm set JeyosGym AppDirectory "$new\packages\server"
   ```

2. Start it:

   ```powershell
   Start-Service JeyosGym
   ```

3. Check that it is running. `Status` must say `Running`:

   ```powershell
   Get-Service JeyosGym
   ```

4. If it is not running, read the end of the log to see why:

   ```powershell
   Get-Content "C:\JeyosData\logs\server.log" -Tail 20
   ```

5. If the cloud backup is set up, start it again:

   ```powershell
   Start-Service JeyosBackup
   ```

6. Sign in as the owner and open **System status**. Check each line with the second student:
   - **App version** is the new version.
   - There is no red warning.
   - **Members** shows the same totals you wrote down in Part 1.
   - **Last update copy** shows tonight's time and says the update passed.
7. Open **Daily report** for today. Its totals match the report printed at closing.
8. Have the door tablet scan the owner's test card. The result appears on the door tablet and in the **Door feed**.
9. Confirm the release. From now, the copy is kept for 14 more days:

   ```powershell
   npm run release:confirm --workspace @jeyos/server
   ```

10. Keep the previous release's folder until the next update. Delete any folder older than that.

## If the upgrade fails

The data is already back the way it was before the update. Only the app needs starting again.

1. Copy the lines under `UPGRADE FAILED` into a message to the team. They say what did not match.
2. Check that the service still points at the running release. This must print `$old` followed by `\packages\server`:

   ```powershell
   & $nssm get JeyosGym AppDirectory
   ```

3. Start the app:

   ```powershell
   Start-Service JeyosGym
   ```

4. Open **System status**. **App version** shows the running release, and **Members** shows the totals from Part 1.
5. If the cloud backup is set up, start fresh replication as `BACKUP-RESTORE.md` Part 5 says. The copy put the database back in time, so the backup starts a new folder. It also starts the backup again.
6. Do not try the update again until the team has fixed the release.

## Going back after the new release has started

Do this only when the new release has a problem the team cannot fix in time, and only within 14 days after confirming it. Anything entered since the update is lost, so:

1. Print the daily report for every day since the update, and keep the paper. These records get typed in again afterwards.
2. Open PowerShell as administrator and type the names from Part 1, step 5 again.
3. Stop the app:

   ```powershell
   Stop-Service JeyosGym
   ```

   If the cloud backup is set up, stop it too:

   ```powershell
   Stop-Service JeyosBackup
   ```

4. Go into the previous release's folder:

   ```powershell
   Set-Location $old
   ```

5. Put the pre-update copy back. It prints which copy it restored:

   ```powershell
   npm run release:restore --workspace @jeyos/server
   ```

6. Point the service at the previous release:

   ```powershell
   & $nssm set JeyosGym AppDirectory "$old\packages\server"
   ```

7. Start it:

   ```powershell
   Start-Service JeyosGym
   ```

8. Open **System status**. **App version** shows the previous release.
9. Type in the printed records as after-outage entries (U13). The daily report marks those days as changed after closing.
10. If the cloud backup is set up, start fresh replication as `BACKUP-RESTORE.md` Part 5 says. It also starts the backup again.

## The rollback drill

Do this once before the first release that changes the database's tables, on a spare PC or a spare data folder, never on the live gym data. Write the date next to each step.

1. Install the previous release with a spare data folder, such as `C:\JeyosDrill`, and add a few test members, renewals, and sales. Set `$env:JEYOS_DATA_DIR = "C:\JeyosDrill"` in every PowerShell window. ____
2. Write down the member totals and today's daily report totals. ____
3. Do Part 1 and Part 2 with the new release. ____
4. Force a mismatch: start the previous release again, sell one day pass, and stop it. The data no longer matches the before snapshot. ____
5. Do Part 3. It must print `UPGRADE FAILED` with a line about the day-pass total. ____
6. Do [If the upgrade fails](#if-the-upgrade-fails). The previous release starts, and the totals match step 2: the day pass from step 4 went away with the copy. ____
7. Do Part 2 to Part 4 again, this time without step 4. It passes. ____
8. Do [Going back after the new release has started](#going-back-after-the-new-release-has-started). The previous release returns with the totals from step 7. ____

## On a team member's own PC

The app refuses to start on a data folder made by an older release, and says to run the upgrade. On a development PC the data is only test data: either run `release:before` from the old code and `release:upgrade` from the new, as above, or delete the test data folder and start fresh.
