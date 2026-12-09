# The owner's guide to the gym app

This guide is for Jeyo's owner. It explains each screen you use, what it is for, and where to find the step-by-step guides for everything else.

Open the app on the gym PC, or on a phone that was set up with [DEVICE-SETUP.md](DEVICE-SETUP.md), and sign in with your owner account. The menu has two groups: **Front desk**, which staff see too, and **Owner**, which only you see.

## Every day

### Door feed

Shows each door scan as it happens, newest first.

1. Open **Door feed** at the desk and leave it open.
2. A member who scans a second time in one day is refused. If you agree to let them in, click **Check in anyway**.

### Register member

For a new member who joins at the desk.

1. Open **Register member**.
2. Type the member's name, phone number, and email if they have one.
3. Read the consent questions to the member, and tick only what they agree to. Keeping their details on the gym PC is required.
4. Click **Register member**.
5. Take their photo, or skip it if they say no.
6. Print their card.

### Check in by name

For a member who forgot their card.

1. Open **Check in by name**.
2. Type part of their name.
3. Check the photo and the status next to their name.
4. Click **Check in** and the member's name.

### Members

Every member with a colored status word: active, expiring soon, or expired.

1. Open **Members**.
2. Click a name to open that member's page. There you can fix their phone or email, change their name, replace a lost card, or renew them.

**Online login.** A member who said yes to the online backup can see their door code, expiry, and visits on their own phone. On their page, click **Give an online login code**, then **Let ... set the password now**, and hand them the device to type the code and a password. It works online within five minutes, at the online service's `/member/sign-in` page, with their member number. A member who forgot their password gets a new code the same way. A member who said no to the online backup can't have one, and the page says so.

**Expiring soon** lists members whose membership ends in the next 7 days, so the desk can remind them.

### Renew

1. Open the member from **Members**.
2. Click **Renew** and the member's name.
3. Choose the plan.
4. Choose how they paid. For GCash or Maya, type the reference number from their phone.
5. Click **Renew**.
6. Check the new expiry date with the member.

### Sell

For drinks, supplements, shakes, and coaching.

1. Open **Sell**.
2. Click each item the customer buys.
3. Choose how they paid.
4. Click **Record sale**.

### Sell day pass

For a walk-in who pays for one day.

1. Open **Sell day pass**.
2. Choose how they paid.
3. Click **Sell day pass**.
4. Give them the printed slip. They scan it at the door.

### Daily report

What the day brought in, the check-ins, and what is low on stock.

1. Open **Daily report**. It opens on today.
2. To see another day, change **Day**.
3. Count the cash drawer and compare it with **Takings**.
4. Compare the GCash and Maya history on your phone with **E-wallet payments**.
5. Click **Print report** to keep a paper copy.

### At closing time: the member list for a power cut

The app asks the desk to print this list at closing time, so the door can still be checked by hand if the power goes out tomorrow.

1. Open **Member list for a power cut**.
2. Click **Print the member list**.
3. Keep the printout at the desk until the next one.

When the power comes back after a cut, type the paper log in with **Enter from the paper log**, following [AFTER-POWER-CUT.md](AFTER-POWER-CUT.md).

## Weekly, or when needed

### Insights

Which members may not renew, and which products will run out soon, with the reason for each.

1. Open **Insights**.
2. Read **Members who may not renew**, and talk to them.
3. Read **Shelf items that may run out**, and restock those under **Restock soon** first.

Insights need about a month of real visits and sales before they say much.

### Corrections

For a mistake in a past record: a wrong payment method, a sale rung up twice, a wrong carried-over date.

1. Open **Corrections**.
2. Choose the day of the mistake.
3. Find the record.
4. Fix it, or void it with a reason. Nothing is deleted: the daily report shows that the day changed.

You can also reach it from **Daily report** with **Correct or void a record from this day**.

### Plans and prices

1. Open **Plans and prices**.
2. Add a plan with its name, length, and price, or change the day-pass price.

A price change never changes what members already paid.

### Products

1. Open **Products**.
2. Add an item with its price, or change a price.
3. Set **Warn when stock is at or under** so the daily report warns you early.

### Stock

1. Open **Stock**.
2. Under **Record a restock**, choose the item and type how many came in.
3. If the shelf count differs from the app, use **Correct a count** and choose the reason.

### Staff

1. Open **Staff**.
2. Add a staff member with their name, sign-in name, and a starting password.
3. When someone leaves, click **Disable** with their name, then follow [When a staff member leaves](DEVICE-SETUP.md#when-a-staff-member-leaves).

### Devices

For the door tablet.

1. Open **Devices**.
2. Click **Get a pairing code**, and type it on the tablet, following [DEVICE-SETUP.md](DEVICE-SETUP.md#the-door-tablet).
3. If the tablet is lost, find it under **Paired tablets** and click **Revoke tablet**.

### Member codes

Only if the member data was ever exposed outside the gym. Every member then needs a new card.

1. Open **Member codes**.
2. Click **Replace every member's code**.

### Add existing member

For a member from the old logbook who is not in the app yet. Follow Part 3 of [GO-LIVE.md](GO-LIVE.md).

### Import check

Checks the members typed in from the logbook against your paper count. Follow Part 4 of [GO-LIVE.md](GO-LIVE.md).

### Closing time

1. Open **Closing time**.
2. Set the time the gym closes. The desk is asked to print the member list then.

### System status

The one place to check after an install, an update, or a power cut.

1. Open **System status**.
2. Read any warning at the top. Each one says what to do.
3. Check **Certificate expires**. Renew the certificate in the month before that date ([OPERATIONS.md](OPERATIONS.md#renewing-the-certificate)).
4. Check that the member totals look right.

If it warns that the PC's clock is behind, fix the clock as the warning says before anyone saves a record.

## Where to find the other guides

| When | Guide |
|---|---|
| Installing the app on a new gym PC | [INSTALL.md](INSTALL.md) |
| Setting up a phone, computer, or the door tablet | [DEVICE-SETUP.md](DEVICE-SETUP.md) |
| The power went out | [AFTER-POWER-CUT.md](AFTER-POWER-CUT.md) |
| Printing, Wi-Fi problems, renewing the certificate, restarting the app | [OPERATIONS.md](OPERATIONS.md) |
| Installing a new version, or going back to the old one | [UPDATE-AND-ROLLBACK.md](UPDATE-AND-ROLLBACK.md) |
| Moving members from the logbook into the app | [GO-LIVE.md](GO-LIVE.md) |
| Taking over the app from the students | [HANDOVER.md](HANDOVER.md) |

Two more guides arrive with later updates: restoring the online backup, and opening the owner view from home.

If something is not in any guide, call the support contact written on the sheet next to the gym PC ([HANDOVER.md](HANDOVER.md), Part 8).
