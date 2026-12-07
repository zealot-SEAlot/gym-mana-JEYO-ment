# Going live: moving the members from the logbook into the app

This guide moves Jeyo's from the paper logbook and the wall list to the app. Every current member is typed in with the expiry date written on paper, and the owner checks the result against a paper count before signing it.

Do it after [INSTALL.md](INSTALL.md) is finished and the System Status screen shows no warnings.

## Who does what

| Person | Job |
|---|---|
| Owner | Signs in as the owner and types every member in. Only the owner account can enter a carried-over date |
| Reader | A second person, a student or a staff member, who reads each date aloud from the paper |
| Release lead | A student who stays nearby to help if the app shows an error |

## Words used in this guide

| Word | What it means here |
|---|---|
| Go-live day | The first day the desk uses the app instead of the logbook |
| Carried-over date | A member's last active day, copied from the logbook or wall list. It is not a payment, so the daily report shows no income for it |
| Paper baseline | The owner's count, on paper, of how many members are still active and how many have already expired on go-live day |

## Part 1. Settle consent before import day

Members carried over from the logbook were not at the desk to agree to the app keeping their details. Settle this with the owner first, and write the answer here: ____________________

1. Print one consent slip per member, with the same three questions as the app's Register screen: keeping their details on the gym PC (required), an online backup copy (optional), and expiry reminders (optional).
2. Ask each member to fill in and sign a slip at the desk in the weeks before go-live.
3. Keep the signed slips in a folder at the desk.
4. On import day, type in only members who signed a slip, and tick the same boxes they ticked.
5. A member who has not signed yet is added by the owner at their first visit, after they sign.

## Part 2. Count the paper baseline

Do this before import day, from the logbook and the wall list.

1. Pick the go-live day and write it here: ____________________
2. List every member on the logbook and the wall list, once each.
3. Next to each name, write their last active day.
4. Count the members whose last active day is on or after go-live day. Write the number: Still active ______
5. Count the members whose last active day is before go-live day. Write the number: Already expired ______
6. The owner signs the count: ____________________

A member's last active day still counts as active, so a member whose date is go-live day itself is still active.

## Part 3. Type in each member

Do this after closing, the day before go-live.

1. Sign in as the owner on the gym PC.
2. Open **Add existing member** in the Owner menu.
3. Type the member's name, phone number, and email from the slip, and tick the boxes they ticked.
4. Click **Register member**.
5. In **Last active day**, type the date from the logbook.
6. The reader reads the same date aloud from the paper. Type it in **Same date, read back from the paper**.
7. Click **Save expiry date**.
8. If the screen says **The two dates differ**, look at the paper together and fix the wrong box. Nothing is saved until both dates match.
9. Take the member's photo now if they are there, or at their next visit from their member page.
10. Tick the name on the paper list.
11. Repeat steps 2 to 10 for every member.

If a date is saved wrong, open **Corrections**, choose the day it was typed in, and void the wrong one under **Carried-over dates** with a reason. Then open the member from **Members** and type the right date at the bottom of their page, read back the same way.

## Part 4. Check the import against the paper

1. Open **Import check** in the Owner menu.
2. Set **Go-live day** to the day from Part 2.
3. Type the paper counts from Part 2 in **Still active on paper** and **Already expired on paper**.
4. Read the message under the table:
   - **The typed-in totals match the paper.** Go on to step 5.
   - **The typed-in totals differ from the paper.** Open **All typed-in members** and compare it with the paper list to find the missing, extra, or wrong entry. Fix it, then start this part again.
5. Look at the 10 members under **Check these 10 against the paper**. The reader finds each one on the paper and reads the date aloud. Every name and date must match exactly.
6. If any of the 10 is wrong, fix it, click **Pick 10 others**, and check 10 more.
7. Click **Print for signing**.
8. The owner signs the printed page and keeps it with the paper baseline.

## Part 5. Check that import day earned nothing

1. Open **Daily report** and choose import day.
2. Under **Income**, check that **Memberships** shows ₱0. Carried-over dates are not payments.
3. Open **System status** and write down the member totals: Active ______ Expiring soon ______ Expired ______

## Part 6. Keep the logbook for two weeks

For the first two weeks after go-live, the desk keeps writing each visit in the paper logbook as well as scanning.

1. Each night, open **Daily report** for that day.
2. Under **Check-ins**, read **All visits**.
3. Count that day's visits in the logbook.
4. Write both numbers in the logbook margin.
5. If they differ by more than one or two, tell the release lead the next morning, with the date.
6. After two weeks with matching counts, the owner may stop the paper logbook. Keep the old logbook.

## When something goes wrong

- **The app shows an error on Save:** write down the member's name and the message, and ask the release lead.
- **The power goes out during import:** follow [AFTER-POWER-CUT.md](AFTER-POWER-CUT.md), then open **Import check** to see who was saved.
- **A member at the door says their date is wrong:** check the logbook. If the app is wrong, the owner voids and retypes it as in Part 3, then tells the member.
