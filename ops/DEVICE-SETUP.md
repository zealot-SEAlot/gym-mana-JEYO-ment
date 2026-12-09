# Setting up phones, computers, and the door tablet

The gym app is a web page that the gym PC serves over the gym Wi-Fi. Before a device can open it without a security warning, the device has to trust the gym authority, the gym's own certificate maker from [INSTALL.md](INSTALL.md#part-6-make-the-certificates). This guide shows how, for each kind of device, and then how to set up the door tablet.

The gym PC's address is written on the card at the desk and in [INSTALL.md](INSTALL.md#part-2-give-the-gym-pc-an-address-that-never-changes), Part 2. In this guide it appears as `https://192.168.1.50/`. Use the real one instead.

## Which devices trust the gym authority

| Device | Trust it? |
|---|---|
| The gym PC and any other gym computer | Yes |
| The door tablet | Yes |
| The owner's phone | Yes |
| Each staff member's phone, while they work at the gym | Yes |
| Members' phones | **Never.** Members use the online service instead |

A device that trusts the gym authority will believe any certificate it makes. The gym authority can only make certificates for the gym PC's name and address, but it is still a trust you give only to people who work at the gym.

## Get the gym authority's file onto the device

The file is `gym-ca.crt`. It is not secret; it only lets a device recognise the gym PC. A copy sits on the gym PC at `C:\Users\Public\Documents\gym-ca.crt`.

Get it onto a phone in one of these ways:

- Email it to yourself from the gym PC and open the email on the phone.
- On Android, connect the phone to the gym PC with a USB cable and copy the file into the phone's **Download** folder.

Never send `gym-ca.key`. That one is secret and stays on the owner's USB drive.

## A Windows computer

1. Sign in to the computer with an administrator account.
2. Copy `gym-ca.crt` to `C:\Users\Public\Documents\` on this computer, if it is not already there.
3. Open PowerShell as administrator: click **Start**, type `PowerShell`, right-click **Windows PowerShell**, and choose **Run as administrator**.
4. Add the gym authority to the computer's trusted list:

   ```powershell
   Import-Certificate -FilePath "C:\Users\Public\Documents\gym-ca.crt" -CertStoreLocation Cert:\LocalMachine\Root
   ```

5. Close every Edge and Chrome window, then open one again, so the browser reads the new list.
6. Use Microsoft Edge or Google Chrome for the gym app. Firefox keeps its own trusted list and may still warn.

## An Android phone or tablet

The menu names differ a little between phone brands. If you cannot find a menu, search Settings for **CA certificate**.

1. Open **Settings > Security & privacy > More security settings > Encryption & credentials**.
2. Tap **Install a certificate**, then **CA certificate**.
3. Read the warning and tap **Install anyway**.
4. Unlock the phone if it asks, then pick `gym-ca.crt` from the **Download** folder.
5. Use Google Chrome for the gym app.

## An iPhone or iPad

An iPhone needs two separate steps: installing the file, and then turning on full trust for it. Without the second step, the warning stays.

1. Open the email with `gym-ca.crt` in Apple's **Mail** app (not Gmail or Outlook) and tap the file. The phone says **Profile Downloaded**.
2. Open **Settings**. Tap **Profile Downloaded** near the top. If it is not there, go to **General > VPN & Device Management** and tap the gym's profile.
3. Tap **Install**, type the phone's passcode, and tap **Install** again.
4. Go to **Settings > General > About > Certificate Trust Settings**.
5. Turn on the switch next to **Jeyo's Gym local authority** and tap **Continue**. This is the extra full-trust step.
6. Use Safari for the gym app.

## Check that it worked

1. On the device, open `https://192.168.1.50/` (the real address). On the gym PC itself, `https://localhost/` also works.
2. The gym's sign-in page appears with no warning. If a warning appears, do not tap through it. Go back over the steps for that device.
3. Add the page to the phone's bookmarks or home screen.

## The door tablet

The door tablet has no staff login. The owner pairs it once with a one-time code, and from then on it can only scan. It cannot open any other screen.

### Pair it

1. Trust the gym authority on the tablet, using the Android or iPad steps above.
2. On the tablet, open Chrome (Android) or Safari (iPad) in a normal window, not incognito or private. A private window forgets the pairing when it closes.
3. Go to `https://192.168.1.50/door` (the real address). The page says **Pair this tablet**.
4. On the gym PC, sign in as the owner and open the **Devices** screen.
5. Click **Get a pairing code**. The code works once and stops working after 10 minutes.
6. On the tablet, type the code into **Pairing code** and tap **Pair**. Dashes, spaces, and small letters do not matter.
7. The tablet says **This tablet is paired as the door tablet.**
8. On the gym PC, click **Refresh list** on the **Devices** screen. The tablet appears under **Paired tablets**.

If the code has expired, click **Get a new code** and type the new one. Only the newest code works.

### Let it use the camera

The door tablet reads member cards with its camera. When the scan page asks to use the camera, tap **Allow**. (The scan page arrives with U22. Until then the tablet only shows that it is paired, and nothing asks for the camera.)

If you tapped **Block** by mistake, allow it again:

- Chrome on Android: tap the icon left of the address, then **Permissions > Camera > Allow**.
- Safari on iPad: **Settings > Safari > Camera > Allow** (on newer iPads, **Settings > Apps > Safari > Camera**).

### Keep it on the scan page and awake

1. Keep the tablet plugged in to power.
2. Stop the screen from turning off:
   - Android: **Settings > Display > Screen timeout**, choose the longest time. If **Developer options** are turned on, also turn on **Stay awake**.
   - iPad: **Settings > Display & Brightness > Auto-Lock > Never**.
3. Lock the tablet to the browser, so people at the door cannot open other apps:
   - Android: turn on **Settings > Security > App pinning** (also called screen pinning). Open the recent apps view, tap the Chrome icon at the top of its window, and tap **Pin**.
   - iPad: turn on **Settings > Accessibility > Guided Access** and set a passcode. In Safari on the door page, press the side button (or the Home button) three times and tap **Start**.
4. Write the unpinning steps or the Guided Access passcode on paper for the owner, not on the tablet.

### When the tablet stops working

| What you see | What to do |
|---|---|
| **Pair this tablet** again | The pairing was lost (browser data cleared, tablet reset, or revoked). Pair it again from step 4 above |
| A security warning | The tablet no longer trusts the gym authority, or the gym PC's address changed. See [AFTER-POWER-CUT.md](AFTER-POWER-CUT.md) |
| The page does not load at all | Check that the tablet is on the gym Wi-Fi and that the gym PC is on |

### Revoke a tablet

If a tablet is lost, stolen, or replaced, the owner opens the **Devices** screen and clicks **Revoke tablet** next to it. Its next scan is refused at once.

## When a staff member leaves

1. The owner opens the **Staff** screen and clicks **Disable** next to the staff member. They are signed out and cannot sign in again. Their name stays on the records they made.
2. Remove the gym authority from their phone, with them, before they go:
   - Android: **Settings > Security & privacy > More security settings > Encryption & credentials > User credentials**, tap the gym authority, and tap **Remove**.
   - iPhone: **Settings > General > VPN & Device Management**, tap the gym's profile, and tap **Remove Profile**.
3. Check: on their phone, the gym's address now shows a security warning.
