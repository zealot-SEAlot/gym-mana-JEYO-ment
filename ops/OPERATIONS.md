# Running the gym app day to day

This guide covers what comes up after the install: Wi-Fi trouble, printing, renewing the certificate, and staff changes. For a power cut, use [AFTER-POWER-CUT.md](AFTER-POWER-CUT.md).

## Where to open the app

| Where you are | Address |
|---|---|
| On the gym PC itself | `https://localhost/` |
| On a phone, the door tablet, or another gym computer | The gym PC's address from the card at the desk, such as `https://192.168.1.50/` |

## When the Wi-Fi fails

The gym PC does not need the Wi-Fi to run the app. Only the phones and the door tablet do.

1. Go to the gym PC and open `https://localhost/` in Edge or Chrome.
2. Sign in and keep working there: check members in, record payments, and sell at the desk. (Desk check-in arrives with U5.)
3. The door tablet cannot reach the gym PC until the Wi-Fi is back, so members check in at the desk meanwhile.
4. When the Wi-Fi is back, reload the door tablet's page and check that it scans.

The install checks this once by unplugging the router ([INSTALL.md](INSTALL.md#part-10-check-the-install), Part 10).

## Printing

### Turn off the page headers and footers

Browsers print the page address and date on every page unless told not to. Do this once on each computer that prints:

1. Open any page of the app and press **Ctrl+P**.
2. Click **More settings**.
3. Untick **Headers and footers**.
4. Print or cancel. The browser remembers the choice.

Member cards print from the **Register member** screen after saving a member. The card prints at its real size, 85.6 by 54 mm, in the top left of the page, with a line to cut along. Leave **Scale** on **Default** in the print window, or the card comes out the wrong size.

### Optional: print without the print window

At closing time the desk is asked to print the **Member list for a power cut**. The owner sets when this reminder starts on the **Closing time** screen. Normally the browser shows a print window first. With kiosk printing, it prints straight to the default printer instead.

1. Set the desk printer as the default printer in **Settings > Bluetooth & devices > Printers & scanners**.
2. Right-click the desktop and choose **New > Shortcut**.
3. For the location, type:

   ```text
   "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --kiosk-printing https://localhost/
   ```

4. Name the shortcut `Gym app (prints at once)` and click **Finish**.
5. Close every Edge window, then open the app with this shortcut. Kiosk printing only works when this shortcut starts Edge.

With kiosk printing on, every print goes straight to the printer, so print member cards carefully.

## Renewing the certificate

The gym PC's certificate lasts about two years. The renewal date is in the owner's calendar from the install (and on the System Status screen once U20 adds it). Renew it in the month before that date. Phones and the tablet need no changes, because the gym authority stays the same.

1. The owner brings the USB drive with the gym authority.
2. On the gym PC, open PowerShell as administrator: click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**.
3. Plug in the USB drive and find its letter under **This PC** in File Explorer, for example `E:`.
4. Type the names the commands use. Change `E:` to the USB drive's letter and `192.168.1.50` to the gym PC's address from the card at the desk:

   ```powershell
   $data = "C:\JeyosData"
   $openssl = "C:\Program Files\Git\usr\bin\openssl.exe"
   $ca = "E:\jeyos-ca"
   $name = $env:COMPUTERNAME.ToLower()
   $ip = "192.168.1.50"
   ```

5. Make the new certificate:

   ```powershell
   & $openssl req -x509 -CA "$ca\gym-ca.crt" -CAkey "$ca\gym-ca.key" -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout "$ca\server.key" -out "$ca\server.crt" -days 825 -subj "/CN=$name" -addext "subjectAltName=DNS:$name,DNS:localhost,IP:$ip,IP:127.0.0.1" -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature" -addext "extendedKeyUsage=serverAuth"
   ```

6. Check it. This must end with `OK`:

   ```powershell
   & $openssl verify -CAfile "$ca\gym-ca.crt" "$ca\server.crt"
   ```

7. Replace the old certificate in the data folder:

   ```powershell
   Copy-Item "$ca\server.crt", "$ca\server.key" -Destination "$data\tls" -Force
   ```

8. Delete the new certificate's key from the USB drive:

   ```powershell
   Remove-Item "$ca\server.key"
   ```

9. Restart the app so it loads the new certificate:

   ```powershell
   Restart-Service JeyosGym
   ```

10. Show the new end date, and put a reminder in the owner's calendar one month before it:

    ```powershell
    & $openssl x509 -in "$data\tls\server.crt" -noout -enddate
    ```

11. Eject the USB drive and give it back to the owner.
12. Open the app on a phone. It loads with no warning.

If the USB drive is lost or broken, the gym authority is gone. Make a new one with [INSTALL.md](INSTALL.md#part-6-make-the-certificates), Part 6, then trust it again on every device with [DEVICE-SETUP.md](DEVICE-SETUP.md), and remove the old one from each device the same way as for a departing staff member.

## When a staff member joins or leaves

- **Joins:** the owner adds them on the **Staff** screen, and their phone is set up with [DEVICE-SETUP.md](DEVICE-SETUP.md).
- **Leaves:** follow [When a staff member leaves](DEVICE-SETUP.md#when-a-staff-member-leaves).

## Checking or restarting the app

In PowerShell as administrator on the gym PC:

1. Show whether the app is running. `Status` should say `Running`:

   ```powershell
   Get-Service JeyosGym
   ```

2. Restart it:

   ```powershell
   Restart-Service JeyosGym
   ```

3. Read the end of its log:

   ```powershell
   Get-Content "C:\JeyosData\logs\server.log" -Tail 20
   ```

Installing a new version of the app is in `UPDATE-AND-ROLLBACK.md` (U20), and the online backup is in `BACKUP-RESTORE.md` (U16).
