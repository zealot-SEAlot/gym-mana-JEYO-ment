# Installing the gym app on the gym PC

This guide sets up Jeyo's gym app on a clean Windows PC at the gym. Follow it from top to bottom, once. It takes about two hours.

When you finish, the app starts on its own whenever the PC turns on, phones and the door tablet on the gym Wi-Fi can open it without security warnings, and the gym's data sits in a folder that only the app can read.

## Words used in this guide

| Word | What it means here |
|---|---|
| Gym PC | The Windows computer at the front desk that runs the app and keeps all the data |
| Data folder | `C:\JeyosData`, the folder that holds the database, member photos, and the app's certificate |
| Service | A program Windows starts by itself when the PC turns on, before anyone signs in |
| Service account | A Windows account made only for the app. Nobody signs in with it |
| Address | The gym PC's number on the Wi-Fi, such as `192.168.1.50`. Phones use it to find the PC |
| Certificate | A small file that proves to phones that they are talking to the real gym PC. Browsers only allow the door tablet's camera on pages that have one |
| Gym authority | The gym's own certificate maker. Every gym device is told to trust it. Its secret key stays on a USB drive the owner keeps |
| PowerShell | The Windows window where you type the commands in this guide |

## Before you start

You need:

- The gym PC, running Windows 10 or 11, and an administrator login for it.
- The router's login, if anyone has it. Part 2 explains what to do without it.
- An empty USB flash drive. It will hold the gym authority's secret key, and the owner keeps it afterwards.
- Internet on the gym PC for the downloads. After the install, the app works without internet.

A small UPS (a battery box that keeps the PC running for a few minutes when the power cuts) is strongly recommended. It gives the PC time to save its work.

## Part 1. Prepare Windows

1. Sign in to the gym PC with an administrator account.
2. Open **Settings > Time & language > Date & time** and turn on **Set time automatically**. The app files every record under the date on this clock, so it must be right.
3. Check that the clock on the taskbar shows the correct date and Manila time.
4. Open **Settings > Windows Update > Advanced options > Active hours**, choose **Manually**, and set them to cover the gym's opening hours. Windows then never restarts for updates while the gym is open.
5. Open **Settings > System > Power** (or **Power & battery**), and under **Screen and sleep** set **When plugged in, put my device to sleep after** to **Never**. A sleeping PC cannot answer the door tablet.
6. Turn on drive encryption, so a stolen PC does not give away member data:
   - Windows Home: **Settings > Privacy & security > Device encryption**, turn it on.
   - Windows Pro: **Control Panel > BitLocker Drive Encryption > Turn on BitLocker**.
7. When Windows shows the encryption recovery key, print it or write it down, and give it to the owner. Do not save it on the gym PC.
8. Make a Windows login for staff: **Settings > Accounts > Other users > Add account > I don't have this person's sign-in information > Add a user without a Microsoft account**. Name it `Gym Desk` and give it a password the owner chooses.
9. Leave the new `Gym Desk` account as a **Standard User**. Never make it an administrator. A standard user cannot open the data folder.

## Part 2. Give the gym PC an address that never changes

Phones and the tablet find the gym PC by its address, and the certificate in Part 6 names that address. If the address changes later, every device has to be set up again, so fix it now.

1. Open PowerShell as administrator: click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**.
2. Find the name of the network connection the gym PC uses (usually `Wi-Fi` or `Ethernet`):

   ```powershell
   Get-NetConnectionProfile
   ```

3. Show the PC's current address, the router's address, and the network card's hardware number (MAC address). Write all three down:

   ```powershell
   Get-NetIPConfiguration
   ```

   ```powershell
   Get-NetAdapter
   ```

4. **If you have the router's login:** sign in to the router in a browser (its address is the `IPv4DefaultGateway` from step 3). Find the page called **DHCP reservation**, **Address reservation**, or **Static lease**, and reserve the PC's current address for its MAC address. Save.
5. **If nobody can sign in to the router:** pick an address near the top of the range, such as `192.168.1.250` if the router is `192.168.1.1`. Check that nothing answers on it. This should print `False`:

   ```powershell
   Test-Connection 192.168.1.250 -Count 2 -Quiet
   ```

6. Still without the router login: open **Settings > Network & internet**, open the gym network's properties, and next to **IP assignment** choose **Edit > Manual**. Turn on IPv4 and type the address you picked, subnet mask `255.255.255.0`, and the router's address as both the gateway and the preferred DNS. Save.
7. Restart the gym PC, open PowerShell as administrator again, and run step 3 again. The address must be the one you reserved or picked.
8. Write the address here and on a card at the desk. Every phone and the tablet will use it:

   > The gym PC's address: `https://______________________/`

## Part 3. Install the tools

1. Download and install **Node.js 24 LTS** from <https://nodejs.org/> (the Windows Installer, `.msi`). Keep the default choices. Do not tick the option that installs extra build tools.
2. Download and install **Git for Windows** from <https://git-scm.com/>. Keep the default choices. Git also brings OpenSSL, the program Part 6 uses to make the certificates.
3. Download **NSSM** from <https://nssm.cc/download>. NSSM turns the app into a Windows service. Use the build the page recommends for Windows 10 and 11.
4. Open the downloaded zip file, and copy the `nssm.exe` from its `win64` folder into a new folder `C:\Program Files\nssm\`.
5. Close PowerShell and open it again as administrator, so it finds the new programs.
6. Check that Node.js is version 24. This prints a version starting with `v24`:

   ```powershell
   node --version
   ```

## Part 4. Get the app and build it

The app goes in `C:\Program Files\Jeyos\app`. Only administrators can change files under `C:\Program Files`, so staff cannot change the app.

1. Type these names into PowerShell. The commands in Parts 4 to 8 use them. If you close PowerShell before Part 8 is done, type them again:

   ```powershell
   $app = "C:\Program Files\Jeyos\app"
   $data = "C:\JeyosData"
   $nssm = "C:\Program Files\nssm\nssm.exe"
   $openssl = "C:\Program Files\Git\usr\bin\openssl.exe"
   ```

2. Download the app's code:

   ```powershell
   git clone https://github.com/zealot-SEAlot/gym-mana-JEYO-ment.git $app
   ```

3. Go into the app folder:

   ```powershell
   Set-Location $app
   ```

4. Install the exact versions of everything the app needs. This takes a few minutes:

   ```powershell
   npm ci
   ```

5. Build the screens:

   ```powershell
   npm run build
   ```

## Part 5. Make the service account and the data folder

The app runs under its own Windows account, `jeyos-svc`, and only that account (plus administrators and Windows itself) can open the data folder.

1. Make a long random password for the service account. Nobody needs to know it, so it is never shown:

   ```powershell
   $bytes = New-Object byte[] 24
   [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   $password = [Convert]::ToBase64String($bytes)
   ```

2. Make the service account. Its password never expires, because an expired password would stop the app from starting:

   ```powershell
   New-LocalUser -Name jeyos-svc -Password (ConvertTo-SecureString $password -AsPlainText -Force) -FullName "Jeyo's gym app" -Description "Runs the gym app. Nobody signs in with it." -PasswordNeverExpires -UserMayNotChangePassword
   ```

3. Make the data folder, with a folder for the certificate and one for the app's log:

   ```powershell
   New-Item -ItemType Directory -Path "$data\tls", "$data\logs"
   ```

4. Lock the data folder so that only Windows itself, administrators, and the service account can open it:

   ```powershell
   icacls $data /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" "jeyos-svc:(OI)(CI)M"
   ```

5. Check the lock. The list must show only `SYSTEM`, `Administrators`, and `jeyos-svc`:

   ```powershell
   icacls $data
   ```

6. Write the setup secret. The owner types it once, in Part 9, to prove they are at the gym PC:

   ```powershell
   $bytes = New-Object byte[] 32
   [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   (($bytes | ForEach-Object { $_.ToString("x2") }) -join "") | Set-Content -Path "$data\setup-secret.txt" -Encoding ascii -NoNewline
   ```

> **Keep the data folder where it is.** Never move it into Documents, Desktop, OneDrive, Google Drive, or Dropbox. Sync programs can break the database while the app writes to it.
>
> **If File Explorer says "You don't currently have permission to access this folder", click Cancel, never Continue.** Continue quietly adds your own account to the folder's lock. Use an administrator PowerShell instead.

## Part 6. Make the certificates

Every command in this part writes to the USB drive, so the gym authority's secret key never touches the gym PC's own disk.

The gym authority is limited to the gym PC's name, its address, and `localhost`. Even if someone copied its key, phones would refuse any certificate it made for another website.

1. Plug in the USB drive and find its drive letter under **This PC** in File Explorer, for example `E:`.
2. Tell PowerShell where the certificate folder goes on the USB drive. Change `E:` to your drive letter:

   ```powershell
   $ca = "E:\jeyos-ca"
   ```

3. Make the folder:

   ```powershell
   New-Item -ItemType Directory -Path $ca
   ```

4. Tell PowerShell the gym PC's name and address. Change `192.168.1.50` to the address from Part 2:

   ```powershell
   $name = $env:COMPUTERNAME.ToLower()
   $ip = "192.168.1.50"
   ```

5. Make the gym authority. It lasts 10 years:

   ```powershell
   & $openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout "$ca\gym-ca.key" -out "$ca\gym-ca.crt" -days 3650 -subj "/CN=Jeyo's Gym local authority" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" -addext "nameConstraints=critical,permitted;DNS:$name,permitted;DNS:localhost,permitted;IP:$ip/255.255.255.255,permitted;IP:127.0.0.1/255.255.255.255"
   ```

6. Make the gym PC's certificate. It lasts 825 days, the longest iPhones accept, and gets renewed every two years:

   ```powershell
   & $openssl req -x509 -CA "$ca\gym-ca.crt" -CAkey "$ca\gym-ca.key" -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout "$ca\server.key" -out "$ca\server.crt" -days 825 -subj "/CN=$name" -addext "subjectAltName=DNS:$name,DNS:localhost,IP:$ip,IP:127.0.0.1" -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature" -addext "extendedKeyUsage=serverAuth"
   ```

7. Check that the gym authority made the certificate. This must end with `OK`:

   ```powershell
   & $openssl verify -CAfile "$ca\gym-ca.crt" "$ca\server.crt"
   ```

8. Copy the certificate and its key into the data folder:

   ```powershell
   Copy-Item "$ca\server.crt", "$ca\server.key" -Destination "$data\tls"
   ```

9. Delete the certificate's key from the USB drive. The gym PC has its copy, and fewer copies are safer:

   ```powershell
   Remove-Item "$ca\server.key"
   ```

10. Put a copy of the gym authority's public file where you can reach it when setting up phones. This file is not secret:

    ```powershell
    Copy-Item "$ca\gym-ca.crt" -Destination "C:\Users\Public\Documents"
    ```

11. Show the date the certificate stops working. Put a reminder in the owner's calendar one month before it:

    ```powershell
    & $openssl x509 -in "$data\tls\server.crt" -noout -enddate
    ```

12. Eject the USB drive and give it to the owner. The owner keeps it somewhere safe, away from the gym PC, and brings it back only to renew the certificate ([OPERATIONS.md](OPERATIONS.md#renewing-the-certificate)).

> `gym-ca.key` on the USB drive is the one secret in this part. Anyone who has it can make certificates that gym devices trust for the gym PC's name and address. Never copy it onto a computer, a phone, a chat, or email.

## Part 7. Open the firewall for the app

1. Mark the gym network as a private network. Use the connection name from Part 2, step 2:

   ```powershell
   Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
   ```

2. Let phones on the gym Wi-Fi reach the app's HTTPS port, 443, and nothing else:

   ```powershell
   New-NetFirewallRule -DisplayName "Jeyo's gym app (HTTPS)" -Direction Inbound -Protocol TCP -LocalPort 443 -Profile Private -Action Allow
   ```

3. Check that no older rule lets Node.js through on other ports. This should print nothing:

   ```powershell
   Get-NetFirewallApplicationFilter -Program "C:\Program Files\nodejs\node.exe" | Get-NetFirewallRule
   ```

4. If step 3 printed any rules, delete them:

   ```powershell
   Get-NetFirewallApplicationFilter -Program "C:\Program Files\nodejs\node.exe" | Get-NetFirewallRule | Remove-NetFirewallRule
   ```

5. Check that no other program already uses port 443. This should print nothing:

   ```powershell
   Get-NetTCPConnection -LocalPort 443 -State Listen -ErrorAction SilentlyContinue
   ```

## Part 8. Install the app as a Windows service

The service is called `JeyosGym`. Windows starts it when the PC turns on, and NSSM restarts it if it ever stops.

1. Create the service. It runs Node.js:

   ```powershell
   & $nssm install JeyosGym "C:\Program Files\nodejs\node.exe"
   ```

2. Tell the service how to run the app. Each line sets one thing:

   ```powershell
   # Run the server's start file from the server folder
   & $nssm set JeyosGym AppDirectory "$app\packages\server"
   & $nssm set JeyosGym AppParameters src\index.ts
   # Tell the app where the data folder is
   & $nssm set JeyosGym AppEnvironmentExtra "JEYOS_DATA_DIR=$data"
   # The name shown in the Services list
   & $nssm set JeyosGym DisplayName "Jeyo's gym app"
   # Start when the PC turns on, and start again if it stops
   & $nssm set JeyosGym Start SERVICE_AUTO_START
   & $nssm set JeyosGym AppExit Default Restart
   # Write the app's messages to a log file in the data folder
   & $nssm set JeyosGym AppStdout "$data\logs\server.log"
   & $nssm set JeyosGym AppStderr "$data\logs\server.log"
   ```

3. Run the service as the service account:

   ```powershell
   & $nssm set JeyosGym ObjectName .\jeyos-svc $password
   ```

4. Start the service:

   ```powershell
   Start-Service JeyosGym
   ```

5. Check that it is running. `Status` must say `Running`:

   ```powershell
   Get-Service JeyosGym
   ```

6. If it is not running, read the end of the log to see why:

   ```powershell
   Get-Content "$data\logs\server.log" -Tail 20
   ```

7. Close PowerShell. That also forgets the service account's password, which nobody needs again. If the service ever has to be set up again, give the account a new password with step 1 of Part 5 and `Set-LocalUser -Name jeyos-svc -Password (ConvertTo-SecureString $password -AsPlainText -Force)`, then repeat step 3 of this part.

> The app uses port 443, the normal HTTPS port, so addresses need no port number. The app can read another port from a `JEYOS_PORT` setting, but then every address needs `:port` added and the firewall rule must change too. Leave it at 443.

## Part 9. Set up the owner account

This works only on the gym PC itself, and only once.

1. Make the gym PC trust the gym authority by following [A Windows computer](DEVICE-SETUP.md#a-windows-computer) in the device setup guide.
2. Open PowerShell as administrator and copy the setup secret to the clipboard:

   ```powershell
   Get-Content "C:\JeyosData\setup-secret.txt" | Set-Clipboard
   ```

3. Open Microsoft Edge or Google Chrome on the gym PC and go to `https://localhost/setup`. There must be no security warning.
4. Paste the setup secret into **Setup secret**.
5. Fill in the owner's name, a sign-in name, and a password of at least 12 characters, and click **Set up**.
6. Print the recovery code the page shows, and keep it somewhere safe, away from the gym PC. It is shown only once, and it is the only way back in if the owner forgets the password.
7. Sign in as the owner and add each staff member on the **Staff** screen.

The setup secret does nothing once the owner account exists, so the file can stay.

## Part 10. Check the install

Do every check. Write the date next to each one.

1. Restart the gym PC and do not sign in. From a phone set up with [DEVICE-SETUP.md](DEVICE-SETUP.md), open the gym PC's address. The sign-in page loads with no warning. ____
2. Sign in to Windows as `Gym Desk` and try to open `C:\JeyosData` in File Explorer. Windows refuses. ____
3. Search the gym PC for the gym authority's key. As administrator, this prints nothing: ____

   ```powershell
   Get-ChildItem -Path C:\ -Recurse -Filter gym-ca.key -ErrorAction SilentlyContinue
   ```

4. Set up the door tablet with [DEVICE-SETUP.md](DEVICE-SETUP.md#the-door-tablet). The owner's **Devices** screen lists it. ____
5. Unplug the router. On the gym PC, `https://localhost/` still opens and staff can still sign in. Plug the router back in. ____
