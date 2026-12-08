# Cloud backup, and restoring it onto a new PC

This guide sets up the gym's cloud backup and brings the gym's data back onto a replacement PC if the gym PC is lost, stolen, or broken. Two people do it: one types the commands, and a second student checks each step.

When the backup is set up, the gym PC copies its database to a private online storage space (a bucket) within seconds of each change whenever it has internet, and copies the photos of members who agreed to the online backup every five minutes. The **System status** screen shows when the last copy finished.

## Words used in this guide

| Word | What it means here |
|---|---|
| Bucket | A private online storage space at the storage provider, like a folder on the internet |
| Storage provider | The company that keeps the bucket. Any provider that speaks "S3", the common bucket language, works |
| Litestream | A small program that copies the database to the bucket after every change. It runs as its own service, `JeyosBackup` |
| Replica | The copy of the database in the bucket, in the folder `replica/<name>` |
| Replica name | The name of the replica's folder, such as `gym-2026-12-08`: `gym-` and the date replication started. It changes after every restore or rollback |
| Key | A key ID and a secret, like a user name and password for the bucket. Each key may do only certain things |
| backup.env | The file in the data folder that holds the gym PC's key. Never copy it anywhere else |
| restore-key.env | The file on the owner's USB drive that holds the restore key. It stays off the gym PC |
| Version | An older copy of a file the bucket keeps for 14 days after the file is replaced or deleted |

## What the bucket holds, and who can read it

| Folder in the bucket | What is in it | Gym PC key | Restore key | Hosted service key (U17) |
|---|---|---|---|---|
| `replica/` | The database copy, and `replica/photos/` with the photos of members who agreed to the online backup | Read, write, delete current files | Read only | No access |
| `publish/` | The filtered copy for the owner's view from home (U17) | Read, write, delete current files | No access | Read only |

Once `backup.env` is in the data folder, the gym PC also uploads the published copy to `publish/` every five minutes, right after the heartbeat (`ONLINE-SETUP.md`).

No key may delete old versions or change the bucket's settings. Only the owner's own provider account can, and it is never used on the gym PC.

What never reaches the bucket: the `local-only.db` file and the `photos\local-only` folder. They hold the name, phone, email, and photo of every member who said "no" to the online backup at registration (R8). After a restore, the desk types those members' details again (Part 6).

## Before you start: what the team must decide

1. **Choose the storage provider** (team decision, still open in the plan). It must offer all of these:
   - The S3 language (most providers do: Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, and others).
   - Versioning, so a deleted or replaced file can be brought back.
   - A lifecycle rule that deletes old versions 14 days after they stop being current.
   - Keys limited to one folder (prefix) of the bucket, and keys that can read but not write.
   - Blocking all public access.
2. Pick a bucket name, such as `jeyos-backup`. Write down the provider's S3 address (endpoint, starting with `https://`) and region.
3. Do the drill in [Prove it on Windows first](#prove-it-on-windows-first) on a spare PC before Part 3 touches the gym PC. Litestream does not officially support Windows, so the team must see it work.

## Part 1. Set up the bucket

The owner does this in the provider's website, signed in to the gym's own provider account. The steps differ by provider; their guide shows where each setting is.

1. Create the bucket. Make it **private**, and turn on **block all public access**.
2. Turn on **versioning**.
3. Add a **lifecycle rule** for the whole bucket: delete non-current (old) versions 14 days after they become non-current, and remove delete markers that have no versions left.
4. Create the **gym PC key**. It may list, read, write, and delete files in `replica/` and `publish/` only. It must not delete versions, change versioning, change lifecycle rules, or change the bucket's policy or access settings.
5. Create the **restore key**. It may list and read files in `replica/` only.
6. Create the **hosted service key** only when U17 starts. It may list and read files in `publish/` only.
7. Write the gym PC key into `backup.env` in [Part 3](#part-3-install-litestream-and-the-backup-service), step 6. Write the restore key into `restore-key.env` on the owner's USB drive the same way, with the restore key's ID and secret instead. Close the provider page without saving the secrets anywhere else.

If the provider uses Amazon's policy language, the gym PC key's policy looks like this. Change `jeyos-backup` to the bucket's name:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::jeyos-backup",
      "Condition": { "StringLike": { "s3:prefix": ["replica/*", "publish/*"] } }
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::jeyos-backup/replica/*", "arn:aws:s3:::jeyos-backup/publish/*"]
    }
  ]
}
```

`s3:DeleteObject` deletes only the current file; deleting a version needs `s3:DeleteObjectVersion`, which this key does not have.

## Part 2. Check the bucket's locks

Do these checks once after Part 1, and again whenever a key or bucket setting changes. They prove the bucket rules in the plan (U16 test scenarios), which the app's own tests cannot reach. Write the date next to each check.

Use a team laptop, never the gym PC. Install the AWS command line tool from <https://aws.amazon.com/cli/>; it works with any S3 provider through `--endpoint-url`. Set up one profile for each key. Each command asks for the key ID and secret, so they never land in the PowerShell history:

```powershell
aws configure --profile jeyos-gym
```

```powershell
aws configure --profile jeyos-restore
```

```powershell
aws configure --profile jeyos-hosted
```

Then type these names, changed to match the bucket:

```powershell
$endpoint = "https://s3.example-provider.com"
$bucket = "jeyos-backup"
```

1. **Nobody can read the bucket without a key.** Upload a test file with the gym PC key, then ask for it with no key. It must print `403`. ____

   ```powershell
   Set-Content -Path test.txt -Value "test"
   aws s3api put-object --bucket $bucket --key replica/test.txt --body test.txt --endpoint-url $endpoint --profile jeyos-gym
   try { Invoke-WebRequest "$endpoint/$bucket/replica/test.txt" -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
   ```

2. **The gym PC key cannot change the bucket's settings.** Each must fail with `AccessDenied`. ____

   ```powershell
   aws s3api put-bucket-versioning --bucket $bucket --versioning-configuration Status=Suspended --endpoint-url $endpoint --profile jeyos-gym
   ```

   ```powershell
   aws s3api delete-bucket-lifecycle --bucket $bucket --endpoint-url $endpoint --profile jeyos-gym
   ```

3. **A file the gym PC key deletes can still be brought back.** Delete the test file, then list its versions with the owner's own provider account (in the provider's website) or the restore key. The old version must still be there. ____

   ```powershell
   aws s3api delete-object --bucket $bucket --key replica/test.txt --endpoint-url $endpoint --profile jeyos-gym
   aws s3api list-object-versions --bucket $bucket --prefix replica/test.txt --endpoint-url $endpoint --profile jeyos-restore
   ```

4. **The gym PC key cannot delete that old version.** Copy the `VersionId` from check 3 into `$version`. It must fail with `AccessDenied`. ____

   ```powershell
   $version = "paste the VersionId here"
   aws s3api delete-object --bucket $bucket --key replica/test.txt --version-id $version --endpoint-url $endpoint --profile jeyos-gym
   ```

5. **The restore key can read the replica but write nothing.** The first works; the second fails with `AccessDenied`. ____

   ```powershell
   aws s3api list-objects-v2 --bucket $bucket --prefix replica/ --endpoint-url $endpoint --profile jeyos-restore
   aws s3api put-object --bucket $bucket --key replica/test2.txt --body test.txt --endpoint-url $endpoint --profile jeyos-restore
   ```

6. **The hosted service key cannot read the replica or write anything** (once U17 makes it). Both fail with `AccessDenied`. ____

   ```powershell
   aws s3api list-objects-v2 --bucket $bucket --prefix replica/ --endpoint-url $endpoint --profile jeyos-hosted
   aws s3api put-object --bucket $bucket --key publish/test.txt --body test.txt --endpoint-url $endpoint --profile jeyos-hosted
   ```

7. **Old versions go after 14 days.** Fifteen days after check 3, list the versions again. The test file's old version must be gone. ____
8. Remove the profiles from the laptop, so no key stays on it:

   ```powershell
   Remove-Item -Recurse -Force "$env:USERPROFILE\.aws"
   ```

## Part 3. Install Litestream and the backup service

On the gym PC, in PowerShell as administrator (click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**).

1. Download Litestream from <https://github.com/benbjohnson/litestream/releases>: the newest `0.5` release's Windows zip for `x86_64`. Write the version here: ________
2. Make Litestream's folder. Only administrators can change files in `C:\Program Files`, so nobody can swap the program:

   ```powershell
   New-Item -ItemType Directory -Path "C:\Program Files\Litestream"
   ```

3. Open the downloaded zip and copy `litestream.exe` into `C:\Program Files\Litestream`.
4. Type these names. Change `$app` if the app is in another folder:

   ```powershell
   $nssm = "C:\Program Files\nssm\nssm.exe"
   $data = "C:\JeyosData"
   $app = "C:\Program Files\Jeyos\app"
   $ls = "C:\Program Files\Litestream"
   ```

5. Copy the settings file and the start script from the app into Litestream's folder:

   ```powershell
   Copy-Item "$app\ops\litestream.yml", "$app\ops\run-litestream.ps1" $ls
   ```

6. Write `backup.env` in the data folder. Notepad opens; paste the lines below, fill in the gym PC key from Part 1 and today's date in the replica name, save, and close Notepad:

   ```powershell
   notepad "$data\backup.env"
   ```

   ```text
   # Jeyo's cloud backup: the gym PC key. Never copy this file anywhere else
   JEYOS_BUCKET_ENDPOINT=https://s3.example-provider.com
   JEYOS_BUCKET_REGION=the provider's region
   JEYOS_BUCKET_NAME=jeyos-backup
   JEYOS_BUCKET_KEY_ID=the gym PC key ID
   JEYOS_BUCKET_SECRET=the gym PC key secret
   JEYOS_REPLICA_NAME=gym-2026-12-08
   ```

7. Write the same replica name into `restore-key.env` on the owner's USB drive. The restore key's file has the same lines, with the restore key's ID and secret.
8. Create the backup service. It runs the start script, which reads `backup.env` and starts Litestream:

   ```powershell
   & $nssm install JeyosBackup "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"
   & $nssm set JeyosBackup AppDirectory $ls
   & $nssm set JeyosBackup AppParameters "-NoProfile -ExecutionPolicy Bypass -File run-litestream.ps1 -EnvFile $data\backup.env replicate -config litestream.yml"
   & $nssm set JeyosBackup AppEnvironmentExtra "JEYOS_DATA_DIR=$data"
   & $nssm set JeyosBackup DisplayName "Jeyo's cloud backup"
   & $nssm set JeyosBackup Start SERVICE_AUTO_START
   & $nssm set JeyosBackup AppExit Default Restart
   & $nssm set JeyosBackup AppStdout "$data\logs\backup.log"
   & $nssm set JeyosBackup AppStderr "$data\logs\backup.log"
   ```

9. Both services run as the service account `jeyos-svc`. Nobody knows its password, so give it a new one and set it on **both** services:

   ```powershell
   $bytes = New-Object byte[] 24
   [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   $password = [Convert]::ToBase64String($bytes)
   Set-LocalUser -Name jeyos-svc -Password (ConvertTo-SecureString $password -AsPlainText -Force)
   & $nssm set JeyosBackup ObjectName .\jeyos-svc $password
   & $nssm set JeyosGym ObjectName .\jeyos-svc $password
   ```

10. Start the backup, and restart the app so it reads `backup.env`:

    ```powershell
    Start-Service JeyosBackup
    ```

    ```powershell
    Restart-Service JeyosGym
    ```

11. Check that both say `Running`:

    ```powershell
    Get-Service JeyosBackup, JeyosGym
    ```

12. If one is not running, read the end of its log: `backup.log` for JeyosBackup, `server.log` for JeyosGym:

    ```powershell
    Get-Content "$data\logs\backup.log" -Tail 20
    ```

13. Close PowerShell. That also forgets the password.

## Part 4. Check that the backup works

1. Wait ten minutes. Sign in as the owner and open **System status**.
2. **Last cloud backup** shows a time from the last few minutes, and there is no red warning about the cloud backup. ____
3. If it says **Not set up**, the app found no `backup.env`: check Part 3, step 6, and restart JeyosGym.
4. If it says **No upload yet** after ten minutes, read `backup.log` (Part 3, step 12) and check that Litestream's counters answer on the gym PC:

   ```powershell
   (Invoke-WebRequest http://127.0.0.1:9090/metrics -UseBasicParsing).Content | Select-String 'operation="PUT"'
   ```

The app checks Litestream every five minutes. It also writes a small "heartbeat" every five minutes, so even on a quiet night there is always something new to copy, and the time stays recent. When no copy has finished for 24 hours, System Status warns. The usual causes are no internet at the gym, the JeyosBackup service stopped, or a key that the provider disabled.

## Part 5. Start fresh replication

Do this after every **restore** (Part 6), every **rollback** (`UPDATE-AND-ROLLBACK.md`, "Going back after the new release has started"), and every **failed upgrade** that put the copy back. In each case the database went back in time, and Litestream must not mix it with the newer copy already in the bucket, so it starts a new folder.

In PowerShell as administrator:

1. Type the names from Part 3, step 4.
2. Stop the backup, if it is running:

   ```powershell
   Stop-Service JeyosBackup
   ```

3. Clear Litestream's own notes about the old copy. This does not touch the database:

   ```powershell
   Set-Location $ls
   $env:JEYOS_DATA_DIR = $data
   powershell -NoProfile -ExecutionPolicy Bypass -File run-litestream.ps1 -EnvFile "$data\backup.env" reset -config litestream.yml "$data\gym.db"
   ```

4. Open `backup.env` and change `JEYOS_REPLICA_NAME` to `gym-` and today's date, such as `gym-2026-12-20`. Write the old name here: ________

   ```powershell
   notepad "$data\backup.env"
   ```

5. Change the replica name on the owner's USB drive (`restore-key.env`) to the same new name. A restore reads whichever name that file says.
6. Start the backup:

   ```powershell
   Start-Service JeyosBackup
   ```

7. Do Part 4.
8. Fourteen days later, do Part 7 for the old name.

## Part 6. Restore onto a replacement PC

Use this when the gym PC is gone or broken. It needs the owner's USB drive with `restore-key.env`. Members who declined the online backup come back without their name, phone, email, or photo, because those never left the old PC; the desk types them again at the end.

1. On the replacement PC, follow `ops/INSTALL.md` Parts 1 to 8, with the same release the gym PC last ran (the newest release tag). **Skip Part 9**: the owner account comes back with the data.
2. Do Part 3 of this guide, steps 1 to 5 (Litestream's program and files). Leave out `backup.env` and the service for now.
3. In PowerShell as administrator, type the names from Part 3, step 4, and stop the app, which made an empty database when it first started:

   ```powershell
   Stop-Service JeyosGym
   ```

4. Delete that empty database, so the restore can put the real one in its place:

   ```powershell
   Remove-Item "$data\gym.db*", "$data\local-only.db*"
   ```

5. Plug in the owner's USB drive. Type its letter, such as `E`:

   ```powershell
   $usb = "E:"
   ```

6. Bring the database back from the bucket. It prints what it downloads and checks the file at the end:

   ```powershell
   Set-Location $ls
   $env:JEYOS_DATA_DIR = $data
   powershell -NoProfile -ExecutionPolicy Bypass -File run-litestream.ps1 -EnvFile "$usb\restore-key.env" restore -config litestream.yml -integrity-check full "$data\gym.db"
   ```

7. Bring the photos back, and mark the members whose details must be typed again:

   ```powershell
   Set-Location "$app"
   npm run backup:finish-restore --workspace @jeyos/server -- "$usb\restore-key.env"
   ```

8. Start the app:

   ```powershell
   Start-Service JeyosGym
   ```

9. Sign in as the owner and check, with the second student:
   - **System status** shows the members' totals the owner remembers or last printed. ____
   - **Members** lists the members, and **Payments** shows recent payments. ____
   - **Daily report** for the last day before the loss matches its printed copy. ____
10. Take the USB drive out and give it back to the owner.
11. Set up the cloud backup on this PC: Part 3 from step 6, with a **new** replica name (Part 5, step 4 explains the name) and the same new name on the USB drive.
12. At the desk, search **Members** for `Re-enter name`. These are the members who declined the online backup. When each one next visits, staff type the phone and email again and take a new photo, and the owner types the name. Their codes, plans, and visits came back with the database, so their cards still work.
13. Fourteen days later, do Part 7 for the old replica name.

The certificate is not in the bucket. Give the replacement PC the old PC's name and address (`ops/INSTALL.md` Part 2), then make its certificate with the gym authority's USB drive as `ops/OPERATIONS.md` does under "Renewing the certificate", so the phones and the door tablet keep working. If that is not possible, do `ops/INSTALL.md` Part 6 and set up each phone and the door tablet again.

## Part 7. Delete an old replica folder

An old replica folder still holds old member data, erased members' included (R62), so it goes 14 days after fresh replication starts.

1. The owner signs in to the provider's website and opens the bucket.
2. Delete the folder `replica/<old name>`, using the name written down in Part 5, step 4. Never delete `replica/photos` or the current name's folder.
3. The bucket keeps the deleted files as old versions for 14 more days, then removes them by itself.

## If System Status warns about the cloud backup

| Warning | What to do |
|---|---|
| Not uploaded for over a day | Check the gym's internet. Check that JeyosBackup is `Running` (`Get-Service JeyosBackup`), and read `backup.log`. Start it if it is stopped |
| Not uploaded anything yet | Wait ten minutes after setup. Then do Part 4, step 4 |

The app keeps working without the backup. Nothing is lost while the internet is down; Litestream catches up when it comes back.

## Prove it on Windows first

Litestream does not officially support Windows (plan, Risks table), so **the team must do this drill before the cloud backup goes on the gym PC**. Use a spare PC with a spare data folder such as `C:\JeyosDrill` and a test bucket or test folder name, never the live gym data. Write the date and the result next to each step.

1. Install the app on the spare PC (`ops/INSTALL.md`) with `C:\JeyosDrill` as the data folder, and add test members (some who decline the online backup, with photos), renewals, payments, and sales. ____
2. Do Part 3 and Part 4 on it. Litestream starts as a service with **no warning about unknown settings** in `backup.log`, and System Status shows a recent **Last cloud backup**. ____
3. Check the counters the app reads: the `operation="PUT"` line from Part 4, step 4 appears, and its number goes up within five minutes, even with nobody using the app. ____
4. Restart the PC without stopping anything first. Both services start by themselves, and the counter keeps going up. ____
5. Print the daily report and write down the member totals. ____
6. Do Part 6 on a **second** laptop, with the restore key. The members, payments, and daily report match step 5; the declined members show `Re-enter name`, with no phone, email, or photo. ____
7. Do Part 5 on the spare PC. The new replica folder appears in the bucket within ten minutes, and a restore from the new name on the second laptop works. ____
8. Do a rollback drill (`UPDATE-AND-ROLLBACK.md`) on the spare PC, then Part 5. The backup shows a recent time again. ____
9. Write down anything that differed from this guide, and fix the guide in the same pull request. ____
