# Setting up the owner's view from home

The owner's view from home lets Jeyo check today's sales, visits, stock, and members expiring soon from any phone, even while the gym PC is off. This guide says what the team must choose and set up before it goes live, and how to try it on your own PC first.

## How it works

1. Every five minutes the gym PC builds a small **published copy**: only today's totals, the stock, each member's expiry date, the members expiring soon, and the owner's password hash. For members who set an online password at the desk, it also holds their password hash, their visits and coaching sessions, and their door code **locked** with a key made from their own password, so only they can open it. Staff accounts, sessions, payment details, and the names, phone numbers, and logins of members who said no to the online backup are never in it.
2. The gym PC **signs** the copy with its own private key and uploads it to a private **bucket** (online file storage), under the `publish/` folder.
3. A small **online service** on a **host** downloads the copy, checks the signature and that the file is sound, and shows it to the owner after sign-in. The page says when the copy was made, such as "last updated 4:10 PM".
4. When the gym's internet is down, the online service keeps showing the last copy with its time. The next copy arrives once the internet is back.

## Words used in this guide

| Word | What it means here |
|---|---|
| Bucket | Private online file storage, such as Cloudflare R2, Backblaze B2, or Amazon S3 |
| Publish prefix | The `publish/` folder in the bucket. Only the published copy goes there |
| Replica prefix | The `replica/` folder in the bucket, for the full Litestream backup (U16). The online service must never be able to read it |
| Host | The company that runs the online service on the internet |
| Secret settings | The host's page for values like keys, which the service reads as environment variables. They never go in the repo |
| Signing key | The gym PC's private key, `publish-signing-key.pem` in the data folder. Only the gym PC has it |
| Public key | One line of text in `publish-public-key.txt` next to the signing key. The online service uses it to check that a copy came from the gym PC |

## What the team must choose

The plan leaves these open (plan, Deferred to Implementation). Decide them together and write the answers in the plan.

1. **The bucket provider.** It must:
   - keep the bucket private, with public access blocked;
   - give keys limited to one folder: the online service's key reads only `publish/`, and the gym PC's key writes `publish/` and `replica/` but cannot delete old versions or change bucket settings (KTD13);
   - keep old versions of files for 14 days (versioning with a lifecycle rule);
   - fit the free or low-cost tier. The gym PC uploads one copy every five minutes, about 8,700 uploads a month, and the online service downloads one every five minutes. Check the provider's limits for uploads ("class A" or "PUT" requests) and downloads.
2. **The host.** It must keep a **persistent disk** for the service's own database (sessions now, the reminder log in U19), run Node 24, give HTTPS on its own address, and keep running between visits so it can fetch copies and, later, send reminders (U19).
3. **Who holds the accounts.** The gym owner should own both accounts, with the team added as helpers, so the gym keeps them after the semester.

Nobody creates an account until the team agrees. Never put a real key in the repo, a chat, or a screenshot.

## What is built and what is still to do

| Part | State |
|---|---|
| Published copy, signature, and checks | Built and tested |
| Online service with the owner's sign-in and view | Built and tested |
| Member sign-in and each member's own page (U18) | Built and tested. Members sign in at `/member/sign-in` |
| A local folder standing in for the bucket | Built, for trying it out and for tests |
| Talking to the real bucket | Built for any provider that speaks S3, with no extra package (U16). Not yet tried against a real bucket, since no provider is chosen: do the checks in `BACKUP-RESTORE.md` Part 2 first |

## Try it on your own PC

You need a test data folder for the gym server, as in the other guides, such as `C:\JeyosTest`, with no `backup.env` in it: with one, the copy goes to the real bucket instead of the folder below. Open two PowerShell windows in the repo folder.

1. In the first window, start the gym server with a folder standing in for the bucket:

   ```powershell
   $env:JEYOS_DATA_DIR = "C:\JeyosTest"
   ```

   ```powershell
   $env:JEYOS_PUBLISH_FOLDER = "C:\JeyosTestBucket"
   ```

   ```powershell
   npm run dev --workspace @jeyos/server
   ```

   The first time, the server makes `C:\JeyosTest\publish-signing-key.pem` and `C:\JeyosTest\publish-public-key.txt`, and puts the first copy in `C:\JeyosTestBucket\publish\published-copy`. It publishes again every five minutes.

2. In the second window, start the online service:

   ```powershell
   $env:JEYOS_ONLINE_DATA_DIR = "C:\JeyosTestOnline"
   ```

   ```powershell
   New-Item -ItemType Directory -Force $env:JEYOS_ONLINE_DATA_DIR
   ```

   ```powershell
   $env:JEYOS_PUBLISH_FOLDER = "C:\JeyosTestBucket"
   ```

   ```powershell
   $env:JEYOS_PUBLISH_PUBLIC_KEY = Get-Content C:\JeyosTest\publish-public-key.txt
   ```

   ```powershell
   npm run dev --workspace @jeyos/online
   ```

3. Open `http://localhost:8080/` and sign in with the owner's gym sign-in name and password. A staff account is refused.
4. Sell something at the gym server, wait five minutes, and reload: the total changes and "last updated" moves on.
5. To try a member login: on the gym server, open a member who said yes to the online backup, click **Give an online login code**, then **Let ... set the password now**, and type the code and a password. Wait five minutes, open `http://localhost:8080/member/sign-in`, and sign in with the member number and that password. The page shows only that member's door code, expiry, visits, and coaching sessions.

## Going live

Do these only after the team has chosen the providers.

1. **Bucket.** Set it up as `BACKUP-RESTORE.md` Part 1 says, with its hosted service key (read `publish/` only), and do the checks in its Part 2.
2. **Gym PC.** Write `backup.env` in the data folder as `BACKUP-RESTORE.md` Part 3 says, never in the repo. Once it is there, the gym PC uploads the published copy to the bucket's `publish/` folder every five minutes, together with the cloud backup, and `JEYOS_PUBLISH_FOLDER` is no longer used. Restart the gym service and check that `publish-public-key.txt` appeared in the data folder.
3. **Host.** Deploy the `packages/online` service with `npm run start --workspace @jeyos/online`, and set these secret settings. With the bucket settings there, leave `JEYOS_PUBLISH_FOLDER` out:

   | Setting | Value |
   |---|---|
   | `JEYOS_ONLINE_DATA_DIR` | The full path of the host's persistent disk |
   | `JEYOS_PUBLISH_PUBLIC_KEY` | The one line in the gym PC's `publish-public-key.txt` |
   | `JEYOS_BUCKET_ENDPOINT` | The provider's S3 address, starting with `https://`, with no path |
   | `JEYOS_BUCKET_REGION` | The provider's region |
   | `JEYOS_BUCKET_NAME` | The bucket's name |
   | `JEYOS_BUCKET_KEY_ID` | The **hosted service key**'s ID, never the gym PC's or the restore key |
   | `JEYOS_BUCKET_SECRET` | The hosted service key's secret |
   | `PORT` | Usually set by the host itself |

4. **Check it.** With the gym PC switched off, the owner opens the address on a phone on mobile data, signs in, and sees the last copy with its time (U17 Verification).

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| "No copy from the gym has arrived yet" | The online service has never received a good copy | Check the gym PC's bucket key and that its service is running |
| "The newest copy wasn't signed by the gym PC" | The public key in the host's settings doesn't match the gym PC, or someone else wrote to the bucket | Copy `publish-public-key.txt` again. If it already matches, the bucket key may have leaked: replace it |
| "The newest copy needs a newer version of this service" | The gym PC was updated and its copy has a new layout | Deploy the same release to the host |
| "The newest copy came from an older gym PC release" | The host was updated before the gym PC | Update the gym PC, or deploy the older release to the host |
| "The copy in storage is older than the one shown here" | Someone put an old copy back in the bucket, or the gym PC's clock went back | Check the gym PC's clock. If it is right, the bucket key may have leaked: replace it |
| "The online storage couldn't be reached" | The host can't reach the bucket | Usually passes by itself. If it lasts, check the online service's bucket key |
| "last updated" is hours old | The gym PC is off or its internet is down | Nothing is lost: the next copy arrives once it is back |

## Replacing the signing key

If the gym PC is replaced or the signing key may have leaked: stop the gym service, delete `publish-signing-key.pem` and `publish-public-key.txt` from the data folder, start the service again, and copy the new `publish-public-key.txt` into the host's `JEYOS_PUBLISH_PUBLIC_KEY`. Until you do, the online view keeps the last copy and shows the signature notice.
