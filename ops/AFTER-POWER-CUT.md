# After a power cut

Print this page and keep it at the desk.

The app saves every record to the disk before the screen says it is saved, so a power cut does not lose saved work. These checks make sure everything came back the way it was before the gym opens again.

## During the power cut

1. Check members in by name from the printed member list, and write every visit, payment, and sale in the paper log with its time. Use the **Member list for a power cut** the desk printed at closing time (in the Front desk menu; the Door feed asks for it from the owner's closing time).
2. Keep every paper page. Nothing gets thrown away until it has been entered.

## When the power comes back

Staff can do steps 1 to 7. If a step fails, follow the "If not" note, or call the owner.

1. Turn on the router and the gym PC. Wait 3 minutes. The app starts on its own; nobody needs to sign in to Windows for it.
2. **Check the clock.** The clock on the gym PC's taskbar shows the right date and Manila time.
   - If not: open **Settings > Time & language > Date & time** and click **Sync now**. If there is no internet, the owner sets the date and time by hand on the same page.
3. **Check that the app is back.** On the gym PC, open `https://localhost/` in Edge or Chrome. The sign-in page appears.
   - If not: call the owner (see [If the app does not come back](#if-the-app-does-not-come-back)).
4. **Check that the gym PC kept its address.** On a staff phone, open the gym's bookmarked address. The sign-in page appears with no warning.
   - If the page loads on the gym PC but not on the phone, the gym PC may have a new address. Call the owner (see [If the gym PC has a new address](#if-the-gym-pc-has-a-new-address)). Do not make new certificates.
5. **Check for a clock warning.** Sign in at the desk. If any screen says *The gym PC's clock is earlier than the last saved record, so nothing was saved*, stop entering records and call the owner.
   - The owner fixes the clock as in step 2, then signs in, opens **Clock** under Owner, reads the date shown, and clicks **The date and time are right**. Saving works again.
6. **Check the last records before the cut.** Ask whoever was on the desk what they saved last, and find it in the app. (The daily report from U11 will show the day's records in one place.)
7. **Check the door tablet.** Look at the door tablet and reload its page.
   - If it shows **Pair this tablet**, the owner pairs it again with [DEVICE-SETUP.md](DEVICE-SETUP.md#pair-it).
   - Scan one member card. The desk screen shows the scan. (Scanning arrives with U5 and U22.)
8. **Enter the paper records.** Enter each visit, payment, and sale from the paper log at the time written on paper, not the time now. Open **Enter from the paper log** in the Front desk menu, choose what the line is, and type the time written on paper in **Time on the paper log**. Staff can enter the last 24 hours; older lines need the owner. Anything the app refuses is listed in the daily report with the reason, so keep that paper page for the owner.
9. Write today's date and your name at the bottom of the paper log page, under "entered".

## If the app does not come back

The owner or a team member does this on the gym PC.

1. Open PowerShell as administrator: click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**.
2. Check the service. `Status` should say `Running`:

   ```powershell
   Get-Service JeyosGym
   ```

3. If it says `Stopped`, start it:

   ```powershell
   Start-Service JeyosGym
   ```

4. Check it again with step 2. If it stops again, read the end of its log and send those lines to the team:

   ```powershell
   Get-Content "C:\JeyosData\logs\server.log" -Tail 20
   ```

## If the gym PC has a new address

The certificate and every phone only know the gym PC's original address, so the fix is to get that address back, not to change the phones.

1. Open PowerShell as administrator and show the gym PC's address:

   ```powershell
   Get-NetIPConfiguration
   ```

2. Compare `IPv4Address` with the address written on the card at the desk and in [INSTALL.md](INSTALL.md#part-2-give-the-gym-pc-an-address-that-never-changes), Part 2.
3. If they differ and the address is reserved in the router, check that the router still has the reservation. Some routers lose their settings in a power cut. Add it again, then restart the gym PC.
4. If they differ and the gym PC has a fixed address set in Windows, open **Settings > Network & internet**, open the gym network's properties, and check that **IP assignment** is still **Manual** with the original address. Fix it and save.
5. Run step 1 again. The address must match the card, and the phones work again.
