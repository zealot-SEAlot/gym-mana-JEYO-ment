# Handing the gym app over to the owner

This checklist leaves the owner able to run Jeyo's gym app alone after the semester, with nothing still in a student's name or on a student's computer. Do it after [GO-LIVE.md](GO-LIVE.md) is signed.

Work through it with the owner, in order. Write the date and initials on each blank as you finish it. The owner signs the last page.

## Part 1. The owner runs each drill alone

A student watches but does not touch the keyboard or give hints unless the owner asks. If the owner gets stuck, fix the guide, not just the gym PC, and try the drill again on another day.

1. Restart the app and check it, following "Checking or restarting the app" in [OPERATIONS.md](OPERATIONS.md#checking-or-restarting-the-app). ____
2. Pretend the power went out: follow [AFTER-POWER-CUT.md](AFTER-POWER-CUT.md) from the start, using the printed member list. ____
3. Do the rollback drill in [UPDATE-AND-ROLLBACK.md](UPDATE-AND-ROLLBACK.md), with a student as the second person. ____
4. If cloud backup is set up, restore it to a spare folder with `BACKUP-RESTORE.md`. If it is not set up, write "not set up": ____
5. Pair the door tablet again, following "Pair it" in [DEVICE-SETUP.md](DEVICE-SETUP.md#pair-it). ____
6. Add a staff account, sign in with it on a phone, then disable it on the **Staff** screen. ____

## Part 2. Student accounts in the app

1. Sign in as the owner and open **Staff**.
2. For each student, click the **Disable** button with their name on it. Disabled accounts keep their names on past records. ____
3. On each student's phone, remove the gym authority, following [When a staff member leaves](DEVICE-SETUP.md#when-a-staff-member-leaves). ____
4. The owner checks that the recovery code from setup is written down and kept away from the gym PC. ____

## Part 3. Outside accounts move into the owner's name

Do each line that applies. Write "none" for a service the gym does not use.

| Service | What it is | Moved to the owner's email | Student logins removed |
|---|---|---|---|
| Cloud storage bucket | Where the online backup copy and photos are kept (cloud backup) | ____ | ____ |
| Hosting | The website the owner opens from home (owner view) | ____ | ____ |
| SMS or email sender | Sends members their expiry reminders | ____ | ____ |
| Code on GitHub | The app's code, which updates come from | ____ | ____ |

For each service:

1. The owner makes their own login on the service with the owner's email, if they have none.
2. A student moves the account, project, or bucket to the owner's login, using the service's own transfer or "add member" page.
3. The owner signs in and checks they can see it.
4. The owner removes every student login from it.
5. If the service bills a card, the owner puts their own payment method on it, and the student's card is removed.

## Part 4. New keys for the storage bucket

If the gym has no cloud backup, write "none" here and skip this part: ____

The gym PC reaches the bucket with an access key that students have seen. Make a new one so the old key stops working.

1. The owner signs in to the storage service and makes a new access key for the gym PC.
2. On the gym PC, put the new key where the old one is, following the cloud backup guide. ____
3. Restart the app. ____
4. Wait 10 minutes, then open **System status** and check that **Last cloud backup** shows a time after the restart. ____
5. The owner deletes the old access key on the storage service. ____

## Part 5. One copy of the gym authority's key

The gym authority's key (`gym-ca.key`) makes certificates that every gym phone trusts. Exactly one copy must exist: on the USB drive the owner keeps, away from the gym PC.

1. The owner plugs in the USB drive and checks that the `jeyos-ca` folder has `gym-ca.key` in it. ____
2. Eject the USB drive. The owner puts it back in its safe place. ____
3. On the gym PC, open PowerShell as administrator: click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**.
4. Search the gym PC for the key. This must print nothing:

   ```powershell
   Get-ChildItem -Path C:\ -Recurse -Filter gym-ca.key -ErrorAction SilentlyContinue
   ```

   ____

5. Each student runs the same search on every computer they used for the project, and deletes any copy it finds:

   ```powershell
   Get-ChildItem -Path C:\ -Recurse -Filter gym-ca.key -ErrorAction SilentlyContinue | Remove-Item
   ```

6. Each student checks chats, email, and cloud folders (OneDrive, Google Drive) for the key, and deletes any copy.
7. Each student signs below that they hold no copy:

   | Student | Signature | Date |
   |---|---|---|
   | | | |
   | | | |
   | | | |

## Part 6. Demo mode off and test data gone

Demo mode shows sample history on the **Insights** screen for class presentations. It is a setting the app reads when it starts, so it is turned off on the gym PC, not on a screen. The sample history lives only in memory, so there is no demo data to delete.

1. On the gym PC, open PowerShell as administrator: click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**.
2. Show the app's settings:

   ```powershell
   & "C:\Program Files\nssm\nssm.exe" get JeyosGym AppEnvironmentExtra
   ```

3. If the list has a line other than `JEYOS_DATA_DIR` and `JEYOS_INSIGHTS_DEMO`, stop and ask the release lead before going on.
4. Set the data folder again with demo mode off. Change `C:\JeyosData` if step 2 showed another folder:

   ```powershell
   & "C:\Program Files\nssm\nssm.exe" set JeyosGym AppEnvironmentExtra "JEYOS_DATA_DIR=C:\JeyosData" "JEYOS_INSIGHTS_DEMO=off"
   ```

5. Restart the app:

   ```powershell
   Restart-Service JeyosGym
   ```

6. Sign in as the owner and open **Insights**. Check that no "Demo mode" banner shows at the top and the screen does not say the numbers come from sample history. ____
7. Open **Members**. For each test member the team made (names like "Test" or a student's name who is not a real member), open them and fill in **Erase this member** at the bottom of their page with the reason "Test member made by the team". ____
8. Open **System status** and check the member totals match the real members only. ____

## Part 7. The certificate renewal date

The gym PC's certificate stops working about two years after install. Phones then show a security warning, and the door tablet stops scanning.

1. Open **System status** and read **Certificate expires**. Write it here: ____________________
2. In the owner's phone calendar, add an event one month before that date, titled "Renew the gym app certificate", with a reminder. ____
3. Write the name and phone number of the person who will renew it: ____________________
4. Add that person's name and number to the calendar event too. ____

They follow "Renewing the certificate" in [OPERATIONS.md](OPERATIONS.md#renewing-the-certificate) and need the owner's USB drive.

## Part 8. Who to call

1. Write the support contact's name: ____________________
2. Their phone number: ____________________
3. What they can help with (for example: "the app won't start", "update the app"): ____________________
4. Tape this page, or a copy of it, next to the gym PC. ____

## Owner sign-off

I ran each drill in Part 1 myself. The outside accounts are in my name, student logins are removed, and I hold the only copy of the gym authority's key.

Owner's signature: ______________________ Date: ____________

Team member's signature: ______________________ Date: ____________
