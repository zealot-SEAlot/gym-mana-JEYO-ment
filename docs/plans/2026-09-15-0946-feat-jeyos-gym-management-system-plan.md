---
title: Jeyo's Hardhit Gym Management System - Plan
type: feat
date: 2026-09-15
topic: jeyos-gym-management-system
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
deepened: 2026-09-15
---

# Jeyo's Hardhit Gym Management System - Plan

## Goal Capsule

- **Objective:** Staff and the owner of Jeyo's Hardhit Fitness Center track memberships, check-ins, walk-in payments, sales, and stock in one system instead of logbooks and a wall list, and the gym keeps checking people in and selling when its internet is down.
- **Means:** A TypeScript web app (Node.js with Express, React, SQLite) running as a Windows service on the gym PC over local HTTPS (KTD1, KTD3, KTD11).
- **Product authority:** This Product Contract, built from the team's one-page concept paper ("Initial Project Concept: Jeyo's Gym Management System") and the client discussion it records. The Planning Contract governs how it is built: requirements win on product behavior, and Key Technical Decisions win on mechanism.
- **Execution profile:** A three-student team over one semester. The team builds the foundation together, then a thin working path from registration to door check-in, then three parallel tracks, then the extras in the cut order of R40.
- **Stop conditions:** Stop and revisit this plan if the door tablet cannot scan over local HTTPS on the real hardware after the KTD4 fallback, if the course does not accept rule-based insights as the AI feature, or if the owner's confirmed report contents or back-entry rules differ from R28 and R48.
- **Who finishes:** The team owns the code. Claude drafts each unit in small steps with the teammate who owns it; that teammate reads each step, runs its tests, and explains the unit in their own words in the pull request, so every member can defend the code. The team commits, opens and reviews pull requests, and merges. No automated agent commits, pushes, or opens pull requests.
- **Open blockers:** None.

---

## Product Contract

### Summary

A gym management web app that runs on the gym's own PC and works on any phone, tablet, or computer on the gym Wi-Fi without internet.
The core covers members on owner-defined plans with color-coded expiry, QR check-in at a door tablet, walk-in day passes, and product and shake sales with stock counts.
After the core, extras are built in a fixed order and cut from the end if the semester runs short: offline owner insights, cloud backup, the owner's view from home, member logins, and expiry reminders.
It is built as a TypeScript web app that runs as a Windows service on the gym PC over local HTTPS, starting with a thin working path from member registration to door check-in.

### Problem Frame

Jeyo's Hardhit tracks memberships in logbooks, so finding one member means flipping through page after page.
Expiry dates are written on a wall, and keeping that list current is a chore.
Stock of protein powder, creatine, and energy drinks is counted by hand, and every sale is written down, including whether a protein shake had banana, egg, or both.
Members skip signing the logbook when they come in, and some non-members use the gym and leave without paying.
The owner has no current view of who is paid up, who trained today, or what sold.
The gym's internet can drop, and the concept paper requires check-in to keep working when it does.

### Actors

- A1. Owner or manager: sets plans and prices, manages stock and staff accounts, reads reports and insights, and checks the business from home.
- A2. Front-desk staff: registers members, takes payments, sells products and shakes, sells walk-in day passes, and checks people in from the desk.
- A3. Member: shows a QR code at the door and, once member logins exist, views their own code, expiry, and visits online.
- A4. Walk-in customer: pays for a single day, at the desk or by GCash or Maya on the door tablet, and enters with a day pass.
- A5. Door tablet: a tablet or spare phone at the entrance that scans codes and shows the result, and takes self-service day-pass requests for staff to approve.

Trainers are not actors in this version (see Scope Boundaries).

### Key Decisions

- **The gym PC is the server; devices reach it over the gym Wi-Fi.** Internet is needed only for the online extras. Governs R1, R2, R5. (session-settled: user-directed — chosen over per-device copies that sync later and over an online-first hosted system: avoids conflicting records between devices and dependence on paid hosting.)
- **From-home screens read the online backup copy and show when it was last updated.** Governs R36, R38. (session-settled: user-directed — chosen over a live connection to the gym PC: from-home features keep working at night and during outages, at the cost of data that can lag.)
- **Walk-ins pay before entering and get a one-day QR pass.** Governs R19, R20, R21, R65. (session-settled: user-directed — chosen over logging a visit to be paid before leaving and over a scanner-controlled door lock: needs no hardware purchase, and front-desk staff make sure every walk-in pays. A self-service pass from the door tablet still needs a staff approval before it exists.)
- **Codes are scanned by a door tablet, with check-in by name at the desk as the fallback.** Governs R13, R14, R16. (session-settled: user-directed — chosen over a door tablet with no fallback and over staff scanning everyone at the desk: fast at busy times and still handles forgotten codes.)
- **A member code works once per day; the door shows the member's photo and staff can override at the desk.** Governs R14, R15, R16. (session-settled: user-directed — chosen over blocking a code only while the member is inside and over phone codes that change every 30 seconds: cheap to build and matches the rule the client already heard.)
- **Membership plans are time-based and defined by the owner.** Governs R6, R7. (session-settled: user-directed — chosen over a fixed monthly plan plus day pass and over visit-count packs: covers student rates and promos without code changes.)
- **Sealed items carry stock counts; shakes are logged with add-ons but do not deduct ingredients.** Governs R22, R23, R24, R25. (session-settled: user-directed — chosen over recipe-based ingredient deduction and over a sales log with no stock: solves the stock problem without recipe math that drifts when bananas spoil.)
- **Payments are cash or GCash/Maya, with the e-wallet reference number typed in by staff.** Governs R27. (session-settled: user-directed — chosen over cash only and over automatic online payment confirmation: works offline and needs no payment-provider verification or fees.)
- **An e-wallet payment can carry a photo of the customer's receipt, and a self-service one must.** Governs R64, R65. A receipt photo is evidence for the owner's end-of-day check, not proof of payment on its own, because a screenshot is easy to edit or reuse: staff still confirm the money reached the gym's own GCash or Maya account before they approve or record it. (session-settled: user-directed, December 2026 — chosen over a reference number alone and over an online payment provider's checkout page, which needs internet, a public address for the gym PC, a registered business account, and a fee on every payment.)
- **The AI feature is offline owner insights: renewal-risk alerts and stock run-out predictions.** Governs R29, R30, R31, R32, R33. (session-settled: user-directed — chosen over a face check at the door, which the user dropped, and over logbook-page scanning, an ask-your-gym assistant, and a busy-hours forecast: runs without internet and protects renewal and sales income.)
- **All extras stay planned and are built after the core in a fixed cut order.** Governs R39, R40. (session-settled: user-directed — chosen over a fixed smaller first version of core, insights, backup, and owner remote view: the team wants the full scope, accepting that the demo scope is settled late.)
- **Trainer features wait for a later version.** (session-settled: user-directed — chosen over trainer client lists with paid sessions, a view-only client list, and full coaching tools: keeps the first version on the problems from the client discussion.) The semi-manager asked for coaching in the Week 3 interview, both monthly and per session. Until trainer features are built, the owner sells coaching as priced menu items with no stock count, so coaching income still reaches payments and the daily report (R24, R27).
- **There is exactly one owner account, used only by the owner.** Governs R49, R50. Setup creates it, and nothing can add a second owner or promote a staff account. (session-settled: team decision, U2a schema session.)
- **Owner and staff sign in with a sign-in name and password, not an email address.** Governs R3, R49, R50. Setup and sign-in happen on the gym PC and the gym Wi-Fi, where no email can be sent or checked, and a forgotten password is reset with the owner's recovery code (R49) or by the owner (R50). (session-settled: team schema session, U2a.)
- **Walk-ins can request a day pass on the door tablet, and staff approve it at the desk.** Governs R19, R20, R65, R66. A walk-in who pays by GCash or Maya enters the reference number on the door tablet and lets the tablet photograph the receipt on their phone. The request waits on the desk screen with a sound, and the pass exists only after a staff member checks the gym's e-wallet account and approves it. Cash still goes to the desk. The form stays on the door tablet on the gym Wi-Fi, never on the online service: the Week 3 staff interview confirmed that unpaid walk-ins are the problem, and an online form would let people in before anyone checked the payment and would stop working when the internet drops. (session-settled: user-directed, December 2026 — chosen over desk-only sales, the version 1 rule.)
- **Early renewals extend from the old expiry date; late renewals start on the payment date.** Members who renew early lose no days. Governs R11.
- **Members use their own phones only through the online service.** Members set their password on a gym device at the desk and view their code, expiry, and visits online, which also works inside the gym while its internet is up. Governs R37, R43. (session-settled: user-directed — chosen over member phones reaching the gym PC over the gym Wi-Fi and over no member self-view in this version: members' phones never show certificate warnings and never need the gym's certificate authority.)
- **A monthly renewal after a month-end clamp returns to the member's original day.** An expiry of January 31 renews to February 28, then to March 31. Governs R55. (session-settled: user-directed — chosen over staying on the clamped day: a member whose expiry falls on the 29th to 31st does not lose days every year.)

### Requirements

**Setup and access**

- R1. The system runs on one computer at the gym, and every in-gym feature works over the gym Wi-Fi with no internet connection.
- R2. Staff and the owner use it from any phone, tablet, or computer on the gym Wi-Fi that has a web browser.
- R3. The owner and each front-desk staff member sign in with their own account.
- R4. Staff can register members, record payments and sales, and check people in, but cannot change prices or plans, delete records, or manage accounts.
- R5. When the gym Wi-Fi fails, staff can still check people in, record payments, and sell directly on the gym PC.
- R41. The owner can correct or void a mistaken sale, payment, or check-in, recording the original values, who made the change, and when, and the correction carries through to stock counts, that day's already-used status, the daily report, and insights.
- R42. The door tablet runs in a scan-only mode, set up and revocable by the owner, that can submit scans and self-service day-pass requests (R65) and show their results but cannot open member records, payments, sales, receipts, or staff screens.
- R45. At a closing time the owner sets, the system prints a list of active members and their expiry dates, which staff use to check members in by name during a power outage.
- R46. After a power outage, staff can enter paper-logged check-ins, payments, and sales with their original times, and each entry is marked as entered after the outage with the staff account that entered it.
- R48. A record entered after an outage counts at its original time for renewal dating (R11) and the once-per-day rule (R15), and staff can back-enter only the last 24 hours, with anything older requiring the owner.
- R49. On a fresh install, a setup screen that works only on the gym PC itself creates the owner account and prints a one-time recovery code for resetting the owner password without internet.
- R50. The owner adds, disables, and resets staff accounts, and a disabled account can no longer sign in but keeps its name on past records. If the owner renames an account, past records keep the name it had when they were entered.
- R51. The owner pairs the door tablet with a one-time code, and revoking it (R42) ends its access immediately.
- R52. An owner or staff sign-in ends after a period of inactivity, so a shift change does not leave records under the previous person's account.
- R56. The gym PC's clock, in Manila time, defines the calendar day for check-ins, day passes, expiry dates, and the daily report.

**Members and plans**

- R6. The owner creates and edits membership plans, each with a name, price, and a length in days or months (for example Monthly, Student Monthly, 3-Month), and sets the walk-in day-pass price.
- R7. Changing a plan's price does not change amounts recorded on past payments.
- R8. Staff register a member with name, contact details, and a photo, recording the member's consent to storing that data on the gym PC, keeping an online backup copy, and receiving expiry reminders; a member who declines a photo can still register. Consent to storing data on the gym PC is required; the online backup copy and reminders are each optional. A member who declines the online copy keeps every gym PC feature but has no member login (R37) and gets no reminders (R38), because both run from the online copy.
- R9. Each member gets a unique, unguessable QR code that staff can print on a card or send to the member as an image, and staff can replace it with a new code that makes the old one invalid at the door.
- R10. The member list marks each member's status with a color: active, expiring soon (7 days or fewer left), or expired.
- R11. A renewal paid on or before the expiry date extends from the old expiry date; a renewal paid after expiry starts on the payment date.
- R12. The desk shows a list of members who are expiring soon.
- R44. The owner can register an existing member with an expiry date carried over from the logbook or wall list, marked as carried over, recording who entered it, and not counted as income in the daily report.
- R47. A member's expiry date is always recalculated from their non-voided membership payments in order, starting from any carried-over date (R44), and voiding a day-pass payment makes that pass invalid.
- R55. The expiry date is the member's last active day. A plan length in months that would land past the end of a shorter month ends on that month's last day (January 31, 2027 plus one month is February 28, 2027), and the next on-time monthly renewal returns to the original day (March 31, 2027).
- R59. Staff can update a member's contact details and photo, only the owner can change a member's name, and every change is logged.
- R60. Plans are retired rather than deleted, and changing a plan's length or price affects only future renewals.
- R62. The owner can permanently erase a former member's personal data on request, removing their name, contact details, photo, and code while keeping their payments and check-ins as anonymous records in reports.

**Check-in**

- R13. A tablet or spare phone mounted at the entrance scans member QR codes and walk-in day passes.
- R14. After each scan, the door screen and the desk screen both show the person's name, their photo when one is on file, and an accept or reject result with the reason.
- R15. A member code is accepted once per calendar day; a second scan that day is rejected with a message that the code was already used today.
- R16. Staff can check an active member in from the desk by name, including a same-day second visit that R15 rejected at the door, while an expired member must renew first.
- R17. An expired member's code is rejected at the door with a message to renew at the desk.
- R18. Every accepted check-in is recorded with its date and time, and a desk check-in also records the staff account that made it.
- R53. Member codes and day passes are random tokens that cannot be worked out from a name, member number, or another code, and a replaced member code (R9) is rejected at the door as an invalid code.
- R54. The server accepts door scans only from a paired door tablet (R51).
- R57. Any accepted check-in, from the door or the desk, uses up that member's scan for the day, and two check-ins for the same member at the same moment cannot both be accepted.
- R58. Every rejected door scan is stored, so a desk check-in can be linked to the rejection it overrode (R28).

```mermaid
flowchart TB
  S["Code scanned at the door"] --> K{"Member code or day pass?"}
  K -->|"unknown code"| X["Reject: invalid code, see desk"]
  K -->|"member code"| E{"Membership active?"}
  E -->|"no"| X2["Reject: expired, renew at desk"]
  E -->|"yes"| U{"Already used today?"}
  U -->|"yes"| X3["Reject: already used today, see desk"]
  U -->|"no"| A["Accept: show name and photo, record check-in"]
  K -->|"day pass"| D{"Bought today and not yet used?"}
  D -->|"no"| X4["Reject: pass not valid, see desk"]
  D -->|"yes"| A
```

**Walk-ins**

- R19. A walk-in pays before using the gym, at the desk or through an approved self-service request (R65), and the recorded payment produces a one-day QR pass as a printed slip or an image on the customer's phone.
- R65. A walk-in paying by GCash or Maya can request a day pass on the door tablet: the tablet shows the day-pass price, takes the e-wallet reference number and a photo of the receipt on the customer's phone, and sends the request to the desk. Staff approve or reject it; approving records the payment under the approving staff account and issues the pass, which the tablet then shows. A request left unanswered for 15 minutes expires, and a request with a reference number already on file is refused before it reaches the desk.
- R20. A day pass is accepted at the door once, only on the day it was bought, and staff can re-admit its holder at the desk later that same day.
- R21. The daily report lists each walk-in's day-pass payment and door entry so staff and the owner can track walk-in payments.

**Sales and stock**

- R22. The owner maintains a product list with prices, and sealed items (for example energy drinks, bottled water, supplement tubs) carry a stock count.
- R23. Selling a sealed item lowers its stock count and warns at a low-stock level the owner sets for that product, and a sale of an item already at zero still goes through with a separate out-of-stock warning.
- R24. Shakes are sold as menu items with optional priced add-ons (for example banana, egg), and each sale records the add-ons chosen. Coaching is sold as a menu item too, and a coaching sale records the member it is for.
- R25. Shake sales do not deduct bulk ingredients such as protein powder, bananas, or eggs.
- R26. The owner records restocks, which raise stock counts and build a purchase history, with the amount paid entered when the owner has it.
- R63. The owner corrects a sealed item's stock count to the number actually on the shelf, choosing a reason (breakage, spoiled, miscount, or other), and the correction is recorded as its own stock movement with who made it and when.

**Payments and reports**

- R27. Every payment records its method, cash or e-wallet (GCash or Maya), and the staff account that entered it, and an e-wallet payment requires a reference number that is not already on file.
- R28. The daily report shows sales split into cash and e-wallet, membership and day-pass income, product and shake sales, check-in counts, the walk-in payments and entries from R21, members expiring soon, low-stock items, each e-wallet payment with its reference number and the staff account that entered it, each desk check-in with the staff account that made it and any door rejection it overrode, and each record entered after an outage.
- R61. When a correction or after-outage entry changes an earlier day, that day's report recalculates and marks that it changed after closing.
- R64. Staff can attach a photo of the customer's receipt to any e-wallet payment, a self-service payment always has one, and the owner and staff can open it from the payment and the daily report. Receipt photos stay on the gym PC, never reach the online copy, and are deleted after a number of days the owner sets.
- R66. Every request that waits for staff approval appears in one pending-approvals list on the desk screen, with a count in the menu and a sound when a new one arrives, and each approval or rejection records the staff account that made it. Self-service day passes (R65) are the first kind of request.

**Owner insights (runs offline)**

- R29. Owner insights run on the gym PC without internet.
- R30. Insights flag members at risk of not renewing, based on a drop in how often they visit, so the owner can contact them before they expire.
- R31. Insights predict when each stocked product will run out, based on its recent sales rate.
- R32. Until there is enough check-in and sales history for a prediction, insights say more data is needed instead of showing one.
- R33. A demo mode loads sample history for presenting insights, kept separate from the gym's real records.

**Online extras (need internet)**

- R34. Whenever the gym PC has internet, it copies the gym's data to an online backup automatically, and the owner can restore that backup onto a replacement PC.
- R35. The owner can view today's sales, attendance, stock, and expiring members from any internet-connected device, without editing.
- R36. Every from-home screen reads the online backup copy, shows when that copy was last updated, and keeps working while the gym PC is off or offline.
- R37. Members sign in to the online service to see their QR code, expiry date, and visit history, from home or inside the gym while its internet is up, first setting their own password on a gym device at the desk with a one-time code staff give them.
- R38. Members receive a reminder by SMS or email shortly before their membership expires and again when it has expired, sent from the online copy only after its first update on or after the day the reminder comes due, so a reminder that comes due while the gym PC is off goes out after the PC next connects.
- R43. Only the owner's sign-in and member sign-ins can read the online copy, and a signed-in member sees only their own code, expiry date, visits, and the coaching sessions bought for them.

```mermaid
flowchart TB
  PC["Gym PC: the system and all records"]
  PC --> W["Gym Wi-Fi, no internet needed"]
  W --> T["Door tablet"]
  W --> SP["Staff phones and tablets"]
  PC -->|"whenever internet is available"| C["Online backup copy"]
  C --> OH["Owner view from home"]
  C --> MH["Member logins on members' own phones, from home or inside the gym while internet is up"]
  C --> RM["Expiry reminders"]
```

**Build order**

- R39. The core (R1 through R28, plus R41, R42, R44, and R45 through R63) is finished and tested before any extra starts. R64, R65, and R66 were added after the version 1 release and are built as U23 and U24.
- R40. Extras are built in this order and cut from the end if the semester runs short: owner insights R29 to R33, then cloud backup R34 with the owner half of R43, then owner view from home R35 and R36, then member logins R37 with the member half of R43, then expiry reminders R38.

### Key Flows

- F1. Member check-in at the door
  - **Trigger:** A member arrives with a printed card or a code on their phone.
  - **Actors:** A3, A5, A2
  - **Steps:** The member scans at the door tablet; the screen shows their name, photo, and result; an accepted scan records the check-in; a rejected member goes to the desk, where staff renew an expired membership or check an active member in by name.
  - **Outcome:** Every door scan and desk check-in is recorded without a logbook.
  - **Covered by:** R13, R14, R15, R16, R17, R18
- F2. Walk-in visit
  - **Trigger:** A non-member wants to train for the day.
  - **Actors:** A4, A2, A5
  - **Steps:** The walk-in pays at the desk; staff record the method and any e-wallet reference number; the walk-in receives a day pass and scans it at the door.
  - **Outcome:** The entry and the payment both appear in the daily report.
  - **Covered by:** R19, R20, R21, R27
- F3. Membership renewal
  - **Trigger:** A member appears on the expiring-soon list or is rejected at the door as expired.
  - **Actors:** A3, A2
  - **Steps:** The member pays at the desk; staff record the payment against a plan; the new expiry date is set per R11; the member's status color updates.
  - **Outcome:** The member's next door scan is accepted.
  - **Covered by:** R10, R11, R12, R27
- F4. Selling a shake and a product
  - **Trigger:** A customer orders a protein shake with banana and egg and an energy drink.
  - **Actors:** A2
  - **Steps:** Staff add the shake with its add-ons and the energy drink to the sale, pick the payment method, and record it.
  - **Outcome:** The sale and add-ons are recorded, energy-drink stock drops by one, and a low-stock warning appears if it reaches its low-stock level.
  - **Covered by:** R22, R23, R24, R25, R27
- F5. Owner's end-of-day review
  - **Trigger:** The gym closes for the day.
  - **Actors:** A1
  - **Steps:** The owner opens the daily report, counts the cash drawer against the cash total, matches e-wallet payments against the GCash and Maya transaction history, reviews the day's walk-in payments and entries, and checks low-stock items; once owner insights are built, the owner also reviews at-risk members and predicted stock-outs.
  - **Outcome:** Missing cash, the day's walk-in payments, and low stock are visible the same day.
  - **Covered by:** R21, R27, R28, R30, R31
- F6. Working through a power outage
  - **Trigger:** The power goes out and the gym PC and router are down.
  - **Actors:** A2, A3, A4
  - **Steps:** Staff check arriving members against the latest printed active-member list; staff write each check-in, payment, and sale on paper; when power returns, staff enter the paper records with their original times.
  - **Outcome:** No visit, payment, or sale from the outage is lost, and the daily report flags the late entries for the owner.
  - **Covered by:** R28, R45, R46
- F7. First-run setup
  - **Trigger:** The system is installed on the gym PC for the first time.
  - **Actors:** A1, A5
  - **Steps:** The owner opens the setup screen on the gym PC, creates the owner account, and keeps the printed recovery code; the owner adds staff accounts; the owner pairs the door tablet with a one-time code.
  - **Outcome:** Staff can sign in, and the door tablet's scans are accepted.
  - **Covered by:** R3, R49, R50, R51, R54
- F8. Self-service walk-in visit
  - **Trigger:** A non-member at the door wants to pay by GCash or Maya without queueing at the desk.
  - **Actors:** A4, A5, A2
  - **Steps:** The walk-in taps "Buy a day pass" on the door tablet and sees the price; they pay to the gym's GCash or Maya QR code posted beside the tablet; they type the reference number and hold their phone's receipt up to the tablet camera; the desk screen chimes and lists the request; staff find the payment in the gym's e-wallet account, open the receipt photo, and approve; the tablet shows the day pass, and the walk-in scans it to enter.
  - **Outcome:** The walk-in gets a pass only after staff confirm the payment, and the payment, the receipt, the approving staff account, and the entry all appear in the daily report.
  - **Covered by:** R19, R20, R21, R64, R65, R66

### Acceptance Examples

- AE1. **Covers R15, R16, R18.** **Given** a member checked in at 6:00 AM, **when** they scan again at 6:00 PM, **then** the door rejects the code as already used today, and staff at the desk can check them in by name with the check-in recorded under the staff account.
- AE2. **Covers R14, R15.** **Given** a friend scans a screenshot of a member's code at 7:00 AM, **when** the door accepts it, **then** the door and desk screens show the real member's photo so staff can spot the mismatch, and the real member's scan later that day is rejected and sent to the desk.
- AE3. **Covers R11.** **Given** a Monthly membership that expires on September 30, **when** the member renews on September 25, **then** the new expiry is October 30; **when** they instead renew on October 5, **then** the new expiry is November 5.
- AE4. **Covers R10.** **Given** today is September 15, **when** a membership expires on September 22, **then** it shows as expiring soon; **when** it expires on September 23, **then** it shows as active.
- AE5. **Covers R20.** **Given** a day pass bought on September 15, **when** it is scanned a second time that day or scanned on September 16, **then** the door rejects it.
- AE6. **Covers R23.** **Given** an energy drink with 6 in stock and a low-stock level of 5, **when** one is sold, **then** stock shows 5 and a low-stock warning appears.
- AE7. **Covers R8, R14.** **Given** a member who declined a photo at registration, **when** they scan at the door, **then** the screen shows their name and result without a photo.
- AE8. **Covers R32.** **Given** the system has recorded one week of check-ins and sales, **when** the owner opens insights, **then** they see that more data is needed rather than predictions.
- AE9. **Covers R36.** **Given** the gym's internet is down from 4:10 PM, **when** a member renews at 6:00 PM and the owner checks from home at 7:00 PM, **then** the owner's screen shows "last updated 4:10 PM" without the renewal, and the renewal appears after the gym PC reconnects.
- AE10. **Covers R15, R46.** **Given** a member was checked in on paper at 7:00 AM during a power outage, **when** staff enter that check-in at 9:00 AM after power returns, **then** it shows a 7:00 AM check-in marked as entered after the outage, and the member's door scan later that day is rejected as already used today.
- AE11. **Covers R41, R47.** **Given** a Monthly membership that expires on September 30, renewed on September 25 (new expiry October 30) and again on October 28, **when** the owner voids the September 25 payment, **then** the October 28 renewal counts as late and the expiry becomes November 28.
- AE12. **Covers R11, R48.** **Given** a membership that expires on September 30, **when** a paper renewal taken at 5:00 PM on September 30 during an outage is entered at 9:00 AM on October 1, **then** it counts as an on-time renewal and the new expiry is October 30.
- AE13. **Covers R48.** **Given** a paper sale from 30 hours ago, **when** a staff member tries to enter it, **then** the entry is refused and the owner can enter it instead.
- AE14. **Covers R55.** **Given** a Monthly membership that expires on January 31, 2027, **when** the member renews on January 30, **then** the new expiry is February 28, 2027.
- AE15. **Covers R57.** **Given** an active member not yet checked in today, **when** the door tablet and the desk check them in at the same moment, **then** only one check-in is accepted and the other is rejected as already used today.
- AE16. **Covers R55.** **Given** a Monthly membership whose January 31, 2027 expiry was renewed on time to February 28, 2027, **when** the member renews again on February 27, **then** the new expiry is March 31, 2027.
- AE17. **Covers R65, R66.** **Given** a walk-in submits a self-service request at 6:00 PM, **when** staff approve it at 6:02 PM, **then** the tablet shows a day pass, the payment is recorded under the approving staff account with its receipt photo, and the pass's first scan is accepted.
- AE18. **Covers R65.** **Given** a self-service request submitted at 6:00 PM, **when** no one answers it by 6:15 PM, **then** it expires, no payment or pass exists, and the tablet tells the walk-in to see the desk.
- AE19. **Covers R65.** **Given** a GCash reference number already recorded on a payment, **when** a walk-in enters it on the door tablet, **then** the request is refused before it reaches the desk.

### Scope Boundaries

**Deferred for later**

- Trainer accounts, client assignment, and paid personal-training sessions.
- Visit-count packs (for example 12 visits within 2 months).
- Automatic confirmation of GCash or Maya payments through a payment provider, including a provider's checkout page (considered again in December 2026 and kept deferred: it needs internet, a public address for the gym PC, and a registered business account).
- Self-service day passes paid in cash, and self-service renewals or sales; R66's approvals list is built so later kinds of request can join it.
- Door locks or turnstiles controlled by the scanner.
- Recipe-based deduction of shake ingredients.
- Editing records from the owner's from-home view.

**Deferred to Follow-Up Work**

- A routine scheduled local database copy to a USB drive; the review kept routine backup in the extras (U16), while the copy taken before each update is part of U20.
- Resetting a forgotten member password from home; resets happen at the desk under KTD13.
- A dedicated USB or Bluetooth hardware QR scanner purchase, needed only if camera scanning proves unreliable on the door tablet (KTD4).

**Outside this product's identity**

- Coaching tools such as workout plans and progress notes; the product runs the gym's front desk and business, not members' training.
- Receipts: the system records every sale and payment but does not issue receipts, printed or electronic, because an app receipt is not a BIR official receipt and the semi-manager raised it only as a question (Week 3 interview). Storing a photo of the customer's own e-wallet receipt (R64) is evidence received, not a receipt issued.
- Barcode or QR scanning of products at the sales screen; staff tap items in a catalog instead (U10).
- Face recognition at the door, which the team dropped; the photo shown on the door screen (R14) is the anti-sharing check.
- Other AI features considered and not chosen: logbook-page scanning, an ask-your-gym assistant, and a busy-hours forecast.

### Dependencies and Assumptions

- Jeyo's already has a desk PC or laptop, a Wi-Fi router, and an internet plan; the gym still needs a tablet or spare phone for the door.
- The gym Wi-Fi lets devices reach each other. Some routers and guest networks block this (client isolation), which only the router's admin login can turn off, so the team checks it at the gym before U14.
- Browsers let a web page use the camera only over a secure connection, so planning must make the door tablet's camera scanning work on the gym network without internet.
- The gym PC stays on during opening hours; the online copy refreshes only while it is on and connected.
- If the router fails, the door tablet cannot reach the gym PC, so check-in moves to the desk (R5).
- A staff member is always at the front desk during opening hours and makes sure every walk-in pays before entering. The system supports this by showing every door scan, including rejected codes, on the desk screen (R14) and recording each walk-in's payment and entry (R21), but it cannot detect a walk-in who never reaches the desk or the scanner.
- Check-in records are complete only if staff require every member to scan at the door or be checked in at the desk; a member who walks past the scanner leaves no record and can look like a drop in visits under R30.
- Member personal data and photos, including the online copy, fall under the Philippine Data Privacy Act of 2012, Republic Act No. 10173, which is why R8 captures consent at registration and R62 honors erasure requests.
- Owner insights need roughly 1 to 2 months of real check-ins and sales before predictions are useful, so the class demo uses the sample data from R33.
- The working system is due for the final demo and defense in December 2026, about 3 months after planning, and the team will try to go live at the gym by then. It is built by a three-member team.
- The course mandates no programming language or framework; planning chooses one with the team's skills in mind.
- The three-member team commits, pulls, and pushes the code themselves; planning should not rely on an automated agent committing code or opening pull requests.
- Customers send GCash and Maya payments only to an account the owner controls, so the owner can match e-wallet payments against its transaction history. The semi-manager confirmed GCash and Maya as the e-wallets the gym takes (Week 3 interview).
- For self-service passes (R65), the gym's GCash and Maya QR codes are printed and posted beside the door tablet, and the desk can see incoming payments on the gym's e-wallet phone, which uses its own mobile data, so approvals keep working when the gym's internet is down.
- Receipt photos (R64) show the customer's name and phone number, so they are personal data under the Data Privacy Act; the gym keeps them only as long as the owner's setting allows, 30 days unless the owner changes it.
- The gym has, or will get, a printer for the closing-time member list in R45.
- Report contents in R28 are inferred from the client discussion and have not been confirmed with the owner.
- The month-end renewal rule in R55 is the team's choice and has not been confirmed with the owner.
- Member logins (R37) need internet even inside the gym, because members' own phones use only the online service.
- The gym is assumed to be small, with hundreds of members rather than thousands; actual member, visitor, and product counts were not gathered.

### Outstanding Questions

**Resolve Before Planning**

- None.

**Deferred to Planning**

- For R38: whether reminders go by SMS, which costs per message, or by email, and how many days before expiry the first one goes out. (U19: email is built and SMS is not; the days before default to 3 and are a host setting. Both are still the owner's to confirm, with the email provider.)
- Which reports matter most to the owner, to confirm R28 with the client.
- For R8 and R44: how members carried over from the logbook give their consent, since they were not present at registration; settle with the owner before go-live (U21).
- For R64 and R65: confirm with the owner and semi-manager that they want self-service passes and receipt photos, the 15-minute request expiry, and the 30-day receipt retention, and who owns U23 and U24 on the team.
### Sources

- Team concept paper, "Initial Project Concept: Jeyo's Gym Management System" (Casas, Amatiaga, Maglasang), kept outside the repo: the client discussion problems, the once-per-day QR rule, and the offline check-in requirement.
- Week 3 staff interview and semi-manager interview with prototype walkthrough (Bisaya transcripts, kept outside the repo): unpaid walk-ins confirmed as a problem, GCash and Maya confirmed, coaching requested, a tap-to-add sales screen requested, and sign-in without internet raised as a concern.
- Philippine Data Privacy Act of 2012 (Republic Act No. 10173): the basis for consent at registration.

---

## Planning Contract

**Product Contract preservation:** changed. R62 (owner erasure of a former member's personal data) was added after the user confirmed it during plan scoping, and R39 now lists it in the core. After the document review, the user decided that members' own phones use only the online service, which reworded R37 and R43, and that monthly renewals return to the original day after a month-end clamp, which extended R55 and added AE16. The Summary gained one sentence on the build approach. KTD12 and KTD13 resolve the former open questions on insight thresholds and online sign-in storage, and a new open question asks how members carried over from the logbook give consent. Every other requirement keeps its meaning and ID. In December 2026, after the version 1 release, the user added receipt photos for e-wallet payments (R64), self-service day passes from the door tablet (R65), and a desk approvals list with a sound (R66). That reworded A4, A5, R19, R42, R39, and the walk-in decisions, added F8, AE17 to AE19, KTD21, U23, and U24, and replaced the rule that walk-ins pay only at the desk.

### Key Technical Decisions

- KTD1. **TypeScript full stack: Node.js 24 LTS with Express 5, React 19 with Vite, and SQLite, in one repo of npm workspaces laid out per KTD16.** One language covers the server, the desk and owner screens, and the camera code the door tablet must run in the browser. Governs R1, R2. (session-settled: user-directed — chosen over a Python FastAPI backend with React and over a C# ASP.NET Core backend with React: the team knows TypeScript, and the browser camera code is JavaScript either way.)
- KTD2. **SQLite through `better-sqlite3` with Drizzle ORM, both pinned to exact versions, set up for a desk PC that can lose power.** Every connection turns on WAL mode, foreign keys, `secure_delete`, a 5-second busy timeout, and `synchronous = FULL`. SQLite documents that WAL with `NORMAL` can roll back recently committed transactions after a power loss, and the gym's write volume is tiny. The schema has no cascading deletes, and each module keeps its own schema file in `packages/domain/src/schema`, re-exported from one index, while `packages/server` keeps the Drizzle config and the generated migrations. Member photos live in a folder on disk under server-generated names and are served only through guarded routes (KTD6). Node's built-in `node:sqlite` and Prisma's current tag are both release candidates, so both were passed over for a PC that runs unattended.
- KTD3. **Local HTTPS with a local certificate authority trusted on every gym device and limited by X.509 name constraints to the gym PC's hostname, its reserved LAN address, and `localhost`.** mkcert cannot add name constraints, so the authority is created with OpenSSL, and even a copied authority key cannot sign trusted certificates for other websites. The certificate is renewed about every two years by following the runbook. After issuing it, the authority's private key leaves the gym PC and the owner keeps it offline, because anyone holding that key can impersonate any website to the staff phones that trust it. A public Let's Encrypt certificate was rejected because renewal needs internet, and browsers only open the camera on secure pages. Only the gym's own devices and the owner's and staff phones trust the authority. Members' phones never install it, and members reach their details only through the hosted service (R37).
- KTD4. **The door tablet scans with the browser's built-in `BarcodeDetector`, loading the `barcode-detector` polyfill where the detector is missing or cannot read QR codes.** The polyfill's WebAssembly file is bundled with the client instead of fetched from a CDN, so scanning works with no internet, and the scan page's content security policy allows `wasm-unsafe-eval`. The same scan page also accepts typed input, so a USB or Bluetooth keyboard-style QR scanner can replace the camera without code changes. The older QR libraries `html5-qrcode` and `zxing-js` are unmaintained.
- KTD5. **Owner and staff use server-side sessions stored in SQLite, and the door tablet uses a paired device token held in an `HttpOnly` cookie.**
  - Passwords are hashed with argon2id, with `bcryptjs` as the fallback if the native install fails, and cookie-authenticated writes carry a CSRF synchronizer token. Each stored hash records which algorithm produced it, passwords are at least 12 characters, and the System Status screen warns while the fallback is in use.
  - Sign-ins, one-time codes, and scans are rate-limited per account, code, or device, with counters and pairing codes stored in SQLite so a restart does not reset them.
  - Every one-time code (recovery, pairing, member access) is random, stored hashed, and has a fixed length, an expiry, and an attempt limit.
  - "On the gym PC itself" is decided from the connection's own address, ignoring forwarded headers, with an allow-list for the Host and Origin headers. Setup also requires a secret that the install script writes to the data folder (`setup-secret.txt`), and the setup routes accept only connections whose local and remote addresses are both loopback (127.0.0.1 or ::1). The operating system delivers those only from the gym PC itself, so a device that claims the gym PC's address on the Wi-Fi still cannot reach them. (Changed in U3a from a separate loopback-only listener: the same guarantee without a second port or server.)
  - Recovery works only on the gym PC and ends every owner session.
  - The device token works only on routes that declare the door: the scan routes and the tablet's own check that it is still paired. The tablet's writes carry its own CSRF token, and the owner sees each device's last scan time and address.
  - Failed sign-ins, exhausted rate limits, and denied requests go to a security log that the System Status screen summarizes (U20).

  Governs R3, R4, R42, R49, R50, R51, R52, R54.
- KTD6. **Every route, including the desk live feed and photo requests, declares its allowed roles where it is defined, and the server refuses to start while any route lacks a declaration.** The permission test discovers routes from the router and checks each one against owner, staff, door device, member, and signed-out requests. Hiding buttons in the React app is not an access control. (Changed in U3b from a guard that denies undeclared routes on each request: refusing to start is stricter, since a forgotten declaration fails every test and CI before it can answer anything, and it needs no change to Express's internal route list.)
- KTD7. **Money is stored as integer centavos parsed from decimal text, and times are stored in UTC.** Amounts are never converted by multiplying a JavaScript number, because ₱1.15 × 100 is not exactly 115. Every record stores its original time, its entry time, and its Manila date, which one shared helper computes from the original time with Luxon. Plan-length math uses Luxon's month addition, which ends on the last day of shorter months. Replay adds the total months since the current run of on-time renewals started to that run's start date, so a clamped February 28 renews to March 31 rather than March 28. A late renewal, a carried-over date, or a plan length in days starts a new run. When the clock is earlier than the latest stored record, the server refuses new records and shows a fix-the-clock screen until the owner confirms the time. Governs R55, R56.
- KTD8. **Membership state is derived, not stored, and every check-in has an explicit kind.**
  - Expiry is replayed from the member's one allowed non-voided carried-over entry and their non-voided membership payments. Payments are ordered by original time, then by row ID, using the plan length, unit, and price recorded on each payment.
  - A check-in is either scan-using or an override. Scan-using means a door accept, the day's first desk check-in, or a back-entered check-in. An override is a desk check-in after the day's scan is used, linked to the stored rejection it overrode.
  - A unique rule on non-voided scan-using check-ins per member per stored Manila date enforces once per day and stops simultaneous door and desk attempts. Overrides and same-day day-pass re-admissions do not count toward it.
  - A second unique rule allows one door entry per day pass.
  - Voiding the scan-using check-in frees the day's scan, and any override stays on record.

  Governs R11, R15, R16, R20, R44, R47, R57.
- KTD9. **One append-only audit log, written in the same transaction as the change it records, with personal before-and-after values kept in a separate table.** Database triggers refuse updates and deletes on both tables. Each row records the table and row it describes, the action, the account that acted, the action time, and the Manila date of the record it changed, which U11 needs for the changed-after-closing marker. The one exception is an R62 erasure, which redacts the member's personal values through a transaction-scoped flag the triggers check and only the erasure service can set. (U8: a member withdrawing the online backup uses the same flag. Their values are copied to the local-only file and blanked in the gym file, which purges the online copy the way an erasure does. A local-only member's personal values live in that file's own `audit_personal_values`, with the same triggers.) The log covers corrections, voids, desk overrides, carried-over entries, after-outage entries, refused back-entries, member edits, and erasures. Governs R41, R44, R46, R48, R59, R62.
- KTD10. **The desk screen receives door results through Server-Sent Events that require an owner or staff session.** Each event carries an ID from one door-event sequence shared by accepted check-ins and rejected scans, so the two kinds never share an ID. After a reconnect or server restart, the desk resumes from the last ID it saw and reloads today's rejections over the normal API. An open feed and automatic reloads never count as session activity for R52. When the session ends or the account is disabled, the feed closes and the desk shows a full-screen sign-in prompt saying door results are paused; after sign-in the feed resumes and highlights the scans that arrived meanwhile. Every rejected scan is stored for R58, after the scanned value is checked for format and shortened, and screens render it only as plain text.
- KTD11. **The server runs as a Windows service through NSSM, under its own Windows account, restarting after crashes and starting on boot.** The data folder is readable only by that account. `node-windows` is a stale beta, and PM2 has no maintained way to run as a Windows service. Docker Desktop was also passed over: it starts only after a user signs in to Windows, keeps data inside a WSL2 virtual disk or a shared Windows folder where SQLite's WAL mode is unreliable, and adds port forwarding between Windows and the container, all of which make an unattended PC that loses power more fragile.
- KTD12. **Owner insights are transparent rules, not a trained model.** A member is at risk when their weekly visit rate over the last 14 days (visits divided by 2) falls below half of their weekly average over the previous 8 weeks and their membership expires within 30 days. A product's days of stock left come from its average daily sales over the last 14 days. Thresholds live in owner settings (KTD18), and demo mode applies only to insights routes, never to scans or sales. Insights say more data is needed until a member has 4 weeks of history or a product has 14 days of sales. Governs R29, R30, R31, R32, R33. (session-settled: user-approved — chosen over a trained machine-learning model: with a few hundred members and a few months of data, rules match or beat a model and can be explained to the owner.)
- KTD13. **Online extras replicate the gym PC's database to a private bucket with Litestream, and a small hosted service publishes a filtered, read-only copy from it.**
  - The gym PC's replication key can write and delete current objects but cannot delete object versions or change bucket settings. Litestream keeps at most 14 days of snapshots, versioning keeps deleted or overwritten objects recoverable for 14 days before a lifecycle rule expires them, and public access is blocked.
  - The gym PC runs a publish job with `packages/domain` that builds a filtered published database: each member's replayed expiry date, their own visit history, their door code encrypted with a key derived from that member's password, daily report totals, the owner and member password hashes, and the heartbeat. That key derivation is separate from the sign-in verifier, so neither the published file nor the stored hashes reveal a working door code; only a member signing in with their own password unwraps their own. It uploads that file to a separate publish prefix. Staff accounts, sessions, devices, codes, audit tables, and payment detail never leave the gym PC in it.
  - The hosted service's key can read only the publish prefix. The full replica is readable only with an owner-held restore key kept offline for restores (U16).
  - The hosted service downloads the published file into a private staging file, checks its integrity, signature, and schema version, and swaps it in atomically. The gym PC signs each published file with a key the hosted service holds separately from any bucket credential, so a stolen bucket key alone cannot plant a file. "Last updated" is the newest heartbeat in that file, which the gym PC writes every five minutes.
  - The hosted service's own database keeps online-only records such as the reminder send log, so swaps never overwrite them. It rate-limits sign-ins, times out idle sessions, and ends a user's sessions when their password hash changes.
  - Bucket, host, and email or SMS provider keys never appear in committed files. The gym PC's services read them from environment variables loaded from the data folder, and the hosted service reads them from the host's secret settings.
  - Member password hashes live on the gym PC and reach the online copy with the next publish. Consent recorded at registration under R8 decides what reaches the online copy: a member who declined it is published without name, contact details, photo, or password hash, like an erased member (R62). Because Litestream copies the whole database file, those members' name, contact details, and photo live in a separate local-only SQLite file in the data folder that Litestream never replicates and the photo upload skips (U8: so do the old and new values of their edits in the audit log); the pre-update copy (U20) still includes it, and the same migration runner manages both files.

  Governs R34, R35, R36, R37, R38, R43. (session-settled: user-approved — chosen over separate online member accounts: a member who forgets their password gets a new one-time code at the desk instead of resetting from home.)
- KTD14. **The core starts with a thin working path, then splits into three parallel tracks.** The path is register a member, print their code, scan it at the door, and see the result on the desk screen. It proves camera scanning and the check-in rules on real hardware before the rest of the core builds on them. The contracts every track relies on are fixed before the tracks split: check-in kinds (U5), the payment entry contract (U6), settings and module schema files (U2), and the client navigation shell with its owner and staff screen groups (U3). Governs R39.
- KTD15. **Testing uses Vitest, Supertest, React Testing Library, and Playwright.**
  - Vitest covers shared rules, domain rules, and server services against a temporary SQLite file per test file.
  - Tests that start the app on a free port and call it with `fetch` cover routes and the KTD6 permission matrix, and React Testing Library covers key screens.
  - Playwright covers the scan path end to end, feeding a recorded QR video to a fake camera.
  - A migration upgrade test applies new migrations to a database built by the previous release.
  - A GitHub Actions check runs type checks, lint, and tests on every pull request.
- KTD16. **Five npm workspaces with one-way dependencies.**
  - `packages/shared` holds browser-safe code: request schemas, money, the Manila-day helper, and role names.
  - `packages/domain` holds the Drizzle table definitions, pure rules, and read queries: expiry replay, status, check-in rules, and report aggregation.
  - `packages/server` runs at the gym, `packages/client` holds the React screens, and `packages/online` is the hosted service.
  - `packages/server` imports all of `domain`; `packages/online` imports `shared` and `domain`'s pure rules only, never the gym's table definitions, and neither server imports the other. The gym PC's publish job runs the expiry replay and report aggregation itself, so the online views show numbers the gym computed.
- KTD17. **Releases move the database forward only, with the services stopped and a verified way back.** From the go-live baseline (U21), migrations only add; before go-live there is no live data, so the team may squash and regenerate migrations. U2's foundation migration creates every core table, so the Phase 3 tracks add code and indexes instead of each carrying a migration the others must rebase on. Each pull request carries at most one migration for each database file, the gym database and the local-only file (U2a schema session, block 8), regenerated after rebasing on main (a `release/` branch that lands several already-checked unit pull requests on main at once is exempt), and CI fails when the schema and migrations drift apart. The schema version is stored in the database, and older code refuses to start on a newer schema. The previous release records the before snapshot and the new release records the after snapshot. Each release lists any intended changes to expiry dates or report totals, and only differences missing from that list restore the copy. Pre-update copies stay in the service-account data folder and are deleted 14 days after their release is confirmed. The update sequence is in the release diagram below. Confirm on the pinned Drizzle version how it rebuilds SQLite tables, since SQLite ignores foreign-key settings changed inside a transaction.
- KTD18. **One typed owner settings table, where each module registers its own keys.** It holds the day-pass price (R6), the closing time (R45), the session idle timeout (R52), and the insight thresholds (KTD12). U2 builds it, so no track waits on another for a setting.
- KTD19. **Payments and back-entries share one entry contract.** Recording a payment runs inside the caller's transaction and takes an entry context: who, the original time, and whether it is a normal or after-outage entry. The R48 window is checked once, in that context. Each owning service (payments, memberships, sales, stock, check-ins, day passes) provides its own void and back-entry operations, built in the unit that owns the service rather than later in U12 or U13. The corrections and outage screens only orchestrate those operations. Governs R27, R41, R46, R48.
- KTD20. **One client navigation shell and one responsive convention for every screen.** The shell built in U3 fixes the owner and staff screen groups, so each track adds its screens into a known place: one entry each in `SCREENS` in `packages/client/src/app/screens.tsx`, in the "desk" group (owner and staff) or the "owner" group, from which both the menu and the routes are built. Below 800 pixels wide, the menu folds behind a Menu button and dense screens such as the daily report, corrections, and sales stack their sections and collapse them instead of showing wide tables. (Redesigned after U24, which moved this point from 640 pixels: the start screen now shows the common jobs, today's visits, members expiring soon, and low stock. The look, with its colors and its one typeface, Archivo, is described at the top of `packages/client/src/app/app.css`.) The client switches screens with React Router (`react-router`) in its declarative mode: `<BrowserRouter>` around the app and `<Routes>` in the shell, so each screen has its own address and the browser's back button works. (Added in U3d: chosen over about 40 lines of our own code on the browser's History API, since later units add many screens with addresses like `/members/42`.) Governs R2.
- KTD21. **Receipt photos are stored like member photos, and approval requests ride the existing desk feed.**
  - A receipt photo goes through the U4b pipeline: size cap, real file type checked from its content, re-encoded by `sharp` with no metadata, saved under a server-generated name in a `receipts/` folder in the data folder, and served only through a guarded owner and staff route (KTD2, KTD6). U16 never uploads that folder, and an hourly job deletes photos older than the owner's retention setting (KTD18) and logs how many. (U23: the folder is `photos/receipts`, beside the member photo folders, so U16, which copies only `photos/online-backup`, leaves it out, and the U20 pre-update copy, which copies all of `photos`, keeps it. Receipts are kept at most 1600 pixels on a side, since 600 is too small to read a reference number. Replacing a receipt writes a `correct` audit row, because a new audit action would rebuild the append-only audit table and drop its triggers.)
  - The door tablet takes the receipt photo with the camera it already uses for scanning, so customers' phones never join the gym Wi-Fi or meet the gym's certificate.
  - Approval requests live in one `approval_requests` table with a `kind` column, a status (waiting, approved, rejected, expired), and the deciding staff account. The desk feed (KTD10) sends a new event type for each new or decided request, the desk plays its sound with the Web Audio API, so no sound file is committed (CI blocks binary files), and the menu shows the waiting count.
  - Approving runs U9's `sellDayPass` inside the same transaction as the status change, with the approving staff account in the entry context, so two desks approving at once give one pass and one payment, and the reference number's unique index still decides.

  Governs R64, R65, R66.

### High-Level Technical Design

The gym PC holds the only live copy of the data. Every device reaches it over the gym Wi-Fi, and the online extras only read a filtered copy.

```mermaid
flowchart TB
  subgraph LAN["Gym Wi-Fi, no internet needed"]
    Door["Door tablet: scan page with paired device token"]
    Desk["Desk PC browser: staff and owner screens"]
    Phones["Staff and owner phones"]
    Printer["Printer: member cards, day-pass slips, closing list"]
  end
  subgraph PC["Gym PC, Windows service account"]
    Server["Express server over HTTPS: API, sessions, device auth, guarded live feed and photos"]
    DB[("SQLite in WAL mode with full sync: members, payments, check-ins, sales, audit log, heartbeat")]
    Photos["Photo folder, readable only by the service account"]
  end
  Door -->|"scan"| Server
  Desk -->|"API requests"| Server
  Server -->|"live feed"| Desk
  Phones -->|"API requests"| Server
  Desk --> Printer
  Server --> DB
  Server --> Photos
  DB -.->|"replica and filtered published file when online, extra"| Bucket["Private bucket: replica and publish prefixes, 14-day versions"]
  Bucket -.->|"publish-prefix read-only key, staging swap"| Hosted["Hosted read-only service, extra"]
  Hosted -.-> Home["Owner and member views online, expiry reminders"]
```

A door scan resolves in one transaction, so the door, the desk, and the database always agree on the result.

```mermaid
sequenceDiagram
  participant T as Door tablet
  participant S as Server
  participant D as SQLite
  participant K as Desk screen
  T->>S: scanned value with device token cookie
  S->>S: check the device token, the scan-route allow-list, and the scan rate limit
  S->>S: check the scanned value's format
  S->>D: find the member code or day pass
  S->>D: in one transaction, replay expiry and insert a scan-using check-in for today's Manila date
  alt accepted
    S-->>T: accept with name and this scan's photo
    S-->>K: live event with door-event ID: accepted
  else rejected: invalid, expired, already used today, or pass not valid
    S->>D: store the shortened rejected value
    S-->>T: reject with reason
    S-->>K: live event with door-event ID: rejected
  end
```

Pairing gives the unattended tablet a narrow, revocable credential instead of a staff login.

```mermaid
sequenceDiagram
  participant O as Owner screen
  participant S as Server
  participant T as Door tablet
  O->>S: request a pairing code
  S-->>O: short-lived one-time code, stored hashed
  T->>S: submit the code once, within its attempt limit
  S-->>T: device token in an HttpOnly cookie, stored hashed on the server
  O->>S: revoke the tablet
  S->>S: delete the device record
  T->>S: next scan is refused until paired again
```

Expiry is always replayed from the membership record, which is what lets voids, corrections, and back-entries stay consistent without editing a stored date.

```mermaid
flowchart TB
  C["The one non-voided carried-over expiry date, if any"] --> Fold
  P["Non-voided membership payments, ordered by original time, then row ID"] --> Fold
  Fold["Apply each payment with its recorded plan length and unit: on or before the current expiry extends from it; after expiry starts on the payment date; months are added from the start of the current run, so a clamped month-end returns to the original day"] --> E["Current expiry date, the last active day"]
  E --> S["Status for today in Manila: active, expiring soon at 7 days or fewer, or expired"]
```

A release reaches the gym PC only through a sequence that can always return to the previous state (KTD17).

```mermaid
flowchart TB
  A["Stop the app and replication services"] --> B["Copy the database with SQLite's backup API, plus the photo folder, into a dated folder"]
  B --> C["Previous release records every member's expiry and the last 90 days of report totals"]
  C --> M["Apply all new migrations in one transaction"]
  M --> D{"Foreign-key and integrity checks pass?"}
  D -->|"no"| R["Restore the copy and start the previous release folder"]
  D -->|"yes"| E{"New release's snapshot differs in a way missing from its intended-changes list?"}
  E -->|"yes"| R
  E -->|"no"| F["Start the new release and check the System Status screen"]
```

### Output Structure

```text
package.json                     npm workspaces and root scripts
tsconfig.base.json
eslint.config.js
vitest.config.ts
playwright.config.ts
.github/workflows/ci.yml
packages/
  shared/src/                    request schemas, money, Manila day, role names
  domain/src/                    expiry replay, status, check-in rules, report aggregation
  server/src/
    app.ts  https.ts  config.ts
    db/  settings/  http/  audit/  auth/  release/
    members/  membership/  plans/  payments/  checkins/  events/
    walkins/  sales/  stock/  reports/  corrections/  outage/
    insights/  backup/
  client/src/
    setup/  auth/  desk/  door/  owner/  print/
  online/src/                    hosted read-only service for the extras, including member logins
e2e/                             Playwright specs and fake-camera fixtures
ops/                             install, device setup, update, power-cut, backup, go-live, and handover runbooks
```

### Phased Delivery

1. **Foundation, whole team:** U1, U2, U3, and the certificate and door-tablet setup from U14. Rotate who drives each unit and review each other's pull requests.
2. **Thin working path:** U4 and U5, then U22 on the real tablet, with U6 built alongside U5.
3. **Parallel tracks, one teammate each:**
   - Members and memberships: U7, U8.
   - Check-in and walk-ins: U9.
   - Sales and stock: U10.
   - The members track is the largest, so the check-in owner takes U13 in phase 4. Each module registers its own router and its own screens in the shell, so three tracks never edit `app.ts` and `AppShell.tsx` at the same time.
4. **Convergence, once U7, U9, and U10 have landed:** U11 daily report and U13 outage support, then U12 corrections, U20 releases and system status, and the rest of U14. Each track finishes its report section query and back-entry operation before this step starts.
5. **Go-live at the gym:** U21, once U20 is in.
6. **Extras in the R40 cut order:** U15 starts as soon as the core units merge and runs alongside U21, so the graded insight feature does not wait on the gym's go-live date, then U16, U17, U18, U19.
7. **Version 2 additions:** U23, then U24, which builds on U23's receipt photos.

### Risks & Dependencies

| Risk | Effect | Mitigation |
|---|---|---|
| Camera scanning fails on the real door tablet | Door check-in breaks | Prove it on the actual tablet in U22, and the scan page accepts a keyboard-style hardware scanner (KTD4) |
| The hosted service is breached | Published member data and password hashes exposed | The gym PC publishes only filtered data, door codes travel wrapped with each member's own password, the host key reads only the publish prefix, online rate limits apply, and the owner can replace every member code at once (KTD13, U8, U18) |
| Anyone on the gym Wi-Fi opens the live feed or photo URLs | Member names and photos collected | Feed and photos behind the session guard, with tests for signed-out and device requests (KTD6, KTD10) |
| The certificate authority key is copied from the gym PC | Fake trusted certificates on staff phones | Name-constrained authority, key kept offline after issuing, service account, and locked data folder (KTD3, KTD11, U14), with handover confirming one copy in the owner's hands (U21) |
| Stored script injection through a scanned code or a member name | Script runs in the owner's session | Strict content security policy, no raw HTML rendering, and scan format checks (U2, KTD10) |
| A migration corrupts live data | Wrong expiries or report totals | Forward-only migrations, the upgrade test, the before-and-after comparison, and a rollback drill (KTD17, U20) |
| A power cut drops recently saved records | A payment the desk showed as saved disappears | Full sync (KTD2) and the after-power-cut check in the runbook (U14) |
| The PC clock resets after a power cut | Records filed under the wrong calendar day | The server refuses new records until the owner confirms the clock (KTD7, R56) |
| No off-site copy exists if cloud backup is cut for time | A disk failure loses data since the last update copy | Copies before each update (U20); routine backup stays in the extras, as decided at review |
| Certificate trust must be set up per device and expires in about two years | Camera blocked or security warnings | Device setup guide with the extra iOS trust step, and the renewal date on the System Status screen (U14, U20) |
| The data folder sits inside OneDrive or another synced folder | Database corruption | Install check, and a warning on the System Status screen (U14, U20) |
| Native modules (`better-sqlite3`, `argon2`, `sharp`) fail to install on the gym PC | Install blocked | Prebuilt Windows binaries, `ignore-scripts` in `.npmrc` so npm never tries to compile them, a Windows install check in U1, and the `bcryptjs` fallback (KTD5) |
| Fast-moving dependencies: Drizzle is pre-1.0 and TypeScript 7 is a new compiler | Breaking changes mid-semester | Exact pins, a committed lockfile, and a toolchain check in U1 |
| Browsers cannot print without a dialog at closing time | Closing list not printed on its own | Desk prompt at closing time, plus the optional kiosk printing setting documented in U14 |
| Erased members' data survives in replicas, old photos, or pre-update copies | Erasure incomplete | `secure_delete`, deletion of current bucket objects with 14-day version expiry, and pre-update copies deleted after 14 days (KTD2, KTD13, KTD17, U8, U16, U20) |
| Wrong carried-over dates at import | Members wrongly rejected or accepted at the door | Double-read entry and reconciliation totals against the paper baseline (U21) |
| Outside accounts stay in students' names | The owner loses access after the semester | Handover moves the bucket, host, and email or SMS accounts to the owner (U21) |
| The course may not accept rule-based insights as the AI feature | Grading risk | Confirm with the instructor early; listed as a Goal Capsule stop condition |
| NPC registration thresholds are uncertain | Compliance gap | The owner checks current NPC guidance; not a build blocker |
| The semester runs short | Extras missing | Core first (R39) and the fixed cut order (R40) |
| A bucket or provider key is committed to the repo | The member database becomes readable or writable by outsiders | Keys only in environment files outside the repo, plus a secret scan in CI (KTD13, U1) |
| The router gives the gym PC a new address after a power cut | Tablet and phones cannot connect, and the certificate no longer matches | Reserve the gym PC's address in the router, or set a fixed address on the gym PC itself when nobody can sign in to the router, before issuing the certificate, and check it after each power cut (U14) |
| The scanning polyfill fetches its WebAssembly file from the internet | Door scanning fails offline on tablets without a built-in detector | Bundle the file with the client and test scanning with the internet disconnected (KTD4, U22) |
| Litestream does not officially support Windows | Cloud backup fails on the gym PC | Prove replication and a restore on the gym PC at the start of U16, before the from-home extras build on it (U16) |
| A rollback after opening discards records entered since the update | Payments, sales, or check-ins lost | Install releases after closing and check the System Status screen before opening; before any later rollback, print the day's records and back-enter them afterward (U13, U20) |
| The door screen keeps showing a member's name and photo after a scan | People walking past see member details | The result clears from the door screen after 5 seconds (U22) |

### System-Wide Impact

- **Access control:** the principals are owner, staff, the door device, members, and the internet-facing hosted service, and every route declares which of them it serves (KTD5, KTD6, KTD13).
- **Failure propagation:**
  - **Wi-Fi drops:** door scans fail, the desk keeps working on the gym PC through `localhost` (R5), and the live feed resumes from its last event (KTD10).
  - **Power cut:** staff switch to the printed list and paper log (U13), full sync keeps saved records, and the clock guard stops wrong-day records (KTD2, KTD7).
  - **Service restart:** sessions, rate-limit counters, and pairing codes survive in SQLite (KTD5).
  - **Failed update:** the copy and previous release come back (KTD17).
  - **Internet down:** replication pauses, the heartbeat shows the copy's real age, and reminders wait (KTD13, R38).
- **Data lifecycle:** records are voided, retired, disabled, or anonymized rather than deleted, and erasure under R62 is the one destructive path.
- **Time:** every day-based rule reads the Manila date stored on each record (KTD7).
- **Privacy:** the database file, photos, certificates, the authority key, service credentials, and backups live outside the repo and are ignored by git.

### Operational Notes

- **Roles:** each release to the gym PC has a release lead and a second student as verifier, and the owner signs off the import and the handover.
- **Runbooks in `ops/`:** `INSTALL.md`, `DEVICE-SETUP.md`, `UPDATE-AND-ROLLBACK.md`, `AFTER-POWER-CUT.md`, `BACKUP-RESTORE.md`, `GO-LIVE.md`, `OWNER-GUIDE.md`, and `HANDOVER.md`.
- **System Status screen (U20):** the shared signal after installs, updates, and power cuts. It shows app version, schema version, clock check, certificate expiry, data folder location, last update copy, last replication, and member totals by status.
- **Gym PC setup:** Windows Update active hours cover opening hours, and a small UPS is recommended.
- **Handover:** outside accounts move into the owner's name, student accounts are disabled and bucket keys rotated, demo mode is turned off, the certificate renewal date goes into the owner's calendar with a named person to renew it, and a support contact is recorded.

### Deferred to Implementation

- The object storage provider for U16 and the hosting provider for U17, chosen for free or low-cost tiers when those extras start. The hosting provider must keep a persistent disk for the online-only database and run scheduled jobs without waiting for incoming requests (U17, U19). (U17: still open. `ops/ONLINE-SETUP.md` lists what the team must choose and set up, and the bucket version of `ObjectStore` is written once the provider is known. Publishing every five minutes is about 8,700 uploads a month, which rules out tiers with low upload limits.)
- Final tuning of the KTD12 thresholds once real check-in and sales data exists.
- The exact session idle timeout for R52, set with the owner during U3.
- How the pinned Drizzle version rebuilds SQLite tables during migrations, checked in U20 before the first migration release (KTD17). (U20: checked; see U20 step 6.)

### Sources & Research

- MDN `getUserMedia` and caniuse `BarcodeDetector`: camera access needs a secure page, and the detector is built into Chromium but missing in Safari (KTD3, KTD4).
- `barcode-detector` on npm: maintained polyfill using ZXing compiled to WebAssembly (KTD4).
- mkcert: a local certificate authority installed per device, with certificates valid for about two years (KTD3).
- Let's Encrypt DNS-PERSIST-01 announcement (February 2026): still needs periodic internet, so it does not fit an offline gym (KTD3).
- `better-sqlite3` API documentation: prebuilt Windows binaries and the online backup API (KTD2, KTD17).
- SQLite documentation on `synchronous` in WAL mode and on `PRAGMA foreign_keys` inside transactions (KTD2, KTD17).
- npm registry versions checked September 2026: Express 5.2.1, React 19.3.0, Vite 8.3.0, Drizzle ORM 0.45.2, Prisma 7.10.0 stable with 8.0.0 in release candidate, Vitest 5.0.0, Playwright 1.63.0 (KTD1, KTD2, KTD15).
- NSSM, `node-windows`, and PM2 maintenance status (KTD11).
- Litestream documentation: continuous SQLite replication to object storage (KTD13).
- Semaphore SMS pricing guide (January 2026): about ₱0.50 per message (U19).
- Reorder-point formula and "the first rule of ML": rules suit small data (KTD12).
- NPC Circular No. 2022-04: registration thresholds for personal data processors (Risks).

---

## Implementation Units

| U-ID | Title | Key files | Depends on |
|---|---|---|---|
| U1 | Workspace scaffold and pull request checks | `package.json`, `.github/workflows/ci.yml` | none |
| U2 | Server foundation: HTTPS, database, settings, time, money, audit | `packages/server/src/db/`, `packages/server/src/settings/`, `packages/shared/src/time.ts` | U1 |
| U3 | Accounts, sessions, device pairing, permissions | `packages/server/src/auth/` | U2 |
| U4 | Member registration, photos, consent, QR codes | `packages/server/src/members/` | U2, U3 |
| U5 | Check-in service, desk check-in, live desk feed | `packages/server/src/checkins/`, `packages/domain/src/checkins/` | U3, U4 |
| U6 | Payments core and entry contract | `packages/server/src/payments/` | U3 |
| U7 | Plans, renewals, and expiry dating | `packages/server/src/plans/`, `packages/domain/src/membership/` | U4, U6 |
| U8 | Member edits, code replacement, erasure | `packages/server/src/members/` | U7 |
| U9 | Walk-in day passes | `packages/server/src/walkins/` | U5, U6 |
| U10 | Products, stock, shakes, sales | `packages/server/src/sales/`, `packages/server/src/stock/` | U6 |
| U11 | Daily report | `packages/domain/src/reports/`, `packages/server/src/reports/` | U7, U9, U10 |
| U12 | Owner corrections and voids | `packages/server/src/corrections/` | U11 |
| U13 | Power outage support | `packages/server/src/outage/` | U5, U7, U10 |
| U14 | Install, device setup, and operations | `ops/` | U2 |
| U15 | Owner insights | `packages/server/src/insights/` | U5, U11 |
| U16 | Cloud backup | `ops/litestream.yml`, `packages/server/src/backup/` | U20 |
| U17 | Owner view from home | `packages/online/src/` | U11 |
| U18 | Member logins | `packages/server/src/members/member-login.ts`, `packages/online/src/member-views.ts` | U17 |
| U19 | Expiry reminders | `packages/online/src/reminders/` | U17 |
| U20 | Releases, migrations, and system status | `packages/server/src/release/`, `ops/UPDATE-AND-ROLLBACK.md` | U2, U3, U11 |
| U21 | Go-live, member import, and handover | `ops/GO-LIVE.md`, `ops/HANDOVER.md` | U7, U14, U20 |
| U22 | Door scan page and end-to-end scan test | `packages/client/src/door/`, `e2e/door-scan.spec.ts` | U5, U14 |
| U23 | Receipt photos on e-wallet payments | `packages/server/src/payments/receipts.ts` | U6, U11 |
| U24 | Self-service day passes and desk approvals | `packages/server/src/approvals/`, `packages/client/src/door/BuyDayPass.tsx` | U9, U22, U23 |

```mermaid
flowchart TB
  U1["U1 Scaffold"] --> U2["U2 Server foundation"]
  U2 --> U3["U3 Accounts and devices"]
  U2 --> U4["U4 Member registration"]
  U3 --> U4
  U2 --> U14["U14 Install and devices"]
  U3 --> U5["U5 Check-in service and feed"]
  U4 --> U5
  U3 --> U6["U6 Payments core"]
  U5 --> U22["U22 Door scan page"]
  U14 --> U22
  U4 --> U7["U7 Plans and expiry"]
  U6 --> U7
  U7 --> U8["U8 Member maintenance"]
  U5 --> U9["U9 Day passes"]
  U6 --> U9
  U6 --> U10["U10 Sales and stock"]
  U7 --> U11["U11 Daily report"]
  U9 --> U11
  U10 --> U11
  U11 --> U12["U12 Corrections"]
  U5 --> U13["U13 Outage support"]
  U7 --> U13
  U10 --> U13
  U2 --> U20["U20 Releases and status"]
  U3 --> U20
  U11 --> U20
  U7 --> U21["U21 Go-live and handover"]
  U14 --> U21
  U20 --> U21
  U5 --> U15["U15 Insights"]
  U11 --> U15
  U20 --> U16["U16 Cloud backup"]
  U11 --> U17["U17 Owner view from home"]
  U17 --> U18["U18 Member logins"]
  U17 --> U19["U19 Reminders"]
  U6 --> U23["U23 Receipt photos"]
  U11 --> U23
  U9 --> U24["U24 Self-service passes and approvals"]
  U22 --> U24
  U23 --> U24
```

### U1. Workspace scaffold and pull request checks

- **Goal:** One repo where every package type-checks, lints, and tests with one command, locally and on every pull request.
- **Requirements:** R39, and the team-workflow assumption in Dependencies and Assumptions.
- **Dependencies:** None.
- **Files:** `package.json`, `.nvmrc`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc`, `.gitignore`, `vitest.config.ts`, `playwright.config.ts`, `.github/workflows/ci.yml`, `packages/shared/package.json`, `packages/shared/src/index.ts`, `packages/domain/package.json`, `packages/domain/src/index.ts`, `packages/server/package.json`, `packages/server/src/index.ts`, `packages/client/package.json`, `packages/client/vite.config.ts`, `packages/client/src/main.tsx`, `packages/online/package.json`, `README.md`
- **Approach:**
  1. Create the five workspaces from KTD16 and pin Node 24 LTS.
  2. Pin Drizzle, TypeScript, and other fast-moving packages to exact versions, and confirm TypeScript 7 works with Vite, Vitest, and ESLint before settling on it.
  3. Add root scripts `typecheck`, `lint`, `test`, `test:coverage`, `test:e2e`, and `build`, and a lint rule that bans rendering raw HTML.
  4. Add a CI workflow on `pull_request` that installs, type-checks, lints, tests with coverage at or above 80 percent, runs `npm audit` at moderate and above, and fails when the schema and migrations drift apart (KTD17), a secret scan finds a committed key, an image or other binary file is added outside `e2e/fixtures`, or a SQL file is added outside `packages/server/src/db/migrations` (a database dump can hold member data).
  5. Ignore the database file, photo folder, certificates, environment files, and build output in `.gitignore`.
- **Execution note:** Mostly scaffolding; prove it with one run of each root script on a Windows machine and a green check on the team's first pull request.
- **Test expectation:** none -- scaffolding; one placeholder test per package proves the runners are wired.
- **Verification:** A fresh clone on Windows passes every root script, and the CI check appears on a pull request.

### U2. Server foundation: HTTPS, database, settings, time, money, audit

- **Goal:** An Express server over local HTTPS that serves the built client and a JSON API, with the database, shared record columns, settings, time and money helpers, security headers, validation, and audit log every later unit uses.
- **Requirements:** R1, R2, R56; the audit log serves R41, R44, R46, R48, R59, R62.
- **Dependencies:** U1.
- **Files:** `packages/server/src/app.ts`, `packages/server/src/https.ts`, `packages/server/src/config.ts`, `packages/server/src/db/client.ts`, `packages/domain/src/schema/index.ts`, `packages/server/drizzle.config.ts`, `packages/server/drizzle.local-only.config.ts`, `packages/server/src/db/migrations/`, `packages/server/src/db/migrations.test.ts`, `packages/domain/src/schema/schema.test.ts`, `packages/server/src/settings/settings.ts`, `packages/server/src/audit/audit-log.ts`, `packages/server/src/http/errors.ts`, `packages/server/src/http/validate.ts`, `packages/server/src/http/security-headers.ts`, `packages/server/src/http/clock-guard.ts`, `packages/shared/src/time.ts`, `packages/shared/src/money.ts`, `packages/shared/src/time.test.ts`, `packages/shared/src/money.test.ts`, `packages/server/src/db/client.test.ts`, `packages/server/src/settings/settings.test.ts`, `packages/server/src/audit/audit-log.test.ts`, `packages/server/src/config.test.ts`, `packages/server/src/https.test.ts`, `packages/server/src/http/validate.test.ts`, `packages/server/src/http/clock-guard.test.ts`, `packages/server/src/app.test.ts`
- **Approach:**
  1. Open SQLite with the KTD2 settings on every connection, and set up the module schema index in `packages/domain/src/schema` with no cascading deletes. One foundation migration creates every core table (members, membership ledger, plans, payments, check-ins, rejections, door events, day passes, products, stock movements, sales, settings, audit), so the Phase 3 tracks add code and indexes rather than competing migrations (KTD17). The same pull request adds the local-only file's first migration, which creates only `member_details`, with each file's migrations in their own folder inside `packages/server/src/db/migrations/` (U2a schema session, block 8).
  2. Define the shared record columns from KTD7: original time, entry time, Manila date, entry mode, and voided state, plus the account that entered the record and a copy of that account's name at the time (R50).
  3. Build the KTD18 settings table with typed, module-registered keys.
  4. Mount the API under `/api`, serve the built client, and add the single-page fallback route, all over HTTPS with certificate paths from config and TLS 1.2 as the minimum version (KTD3).
  5. Send a strict content security policy, `frame-ancestors 'none'`, HSTS, and no-store caching on `/api`, and set session cookies `Secure`, `HttpOnly`, and `SameSite=Strict`.
  6. Add the Manila-day helper, plan-length addition, and decimal-text centavo parsing to `packages/shared` (KTD7).
  7. Add the audit log and personal-values table with triggers that refuse updates and deletes, and build the erasure exception as a transaction-scoped flag that only the erasure service sets (KTD9, U8).
  8. Add the clock guard from KTD7 as one database trigger on each table with the shared record columns, so no service can forget it, and validate request bodies with shared Zod schemas through one error handler, which answers a refused record with 409 `clock_behind`. Confirming the clock resets the latest entry time to the confirmed time. (session-settled: U2c pairing session; a guard on every POST request would also block sign-in and the confirmation itself.) (Clock follow-up: the owner confirms on the owner-only Clock screen, through `GET /api/clock` and `POST /api/clock/confirm`. The screen shows the PC's time in gym time, warns while it reads behind the last saved record, and asks the owner to read the date once more before confirming. Who confirmed and when stays in `system_state`, so it needs no audit row.)
- **Execution note:** ships as three pull requests: database, schema and the time and money helpers; HTTPS, headers and validation; settings, the audit log and the clock guard. The clock guard waits for the third because it ships with the audit triggers in the same hand-written migration, and stores the owner's time confirmation in the system state row (U2a schema session, block 2).
- **Test scenarios:**
  - 2026-09-15T15:59:59Z falls on September 15 in Manila, and 2026-09-15T16:00:00Z falls on September 16.
  - January 31, 2027 plus one month is February 28, 2027, plus two months is March 31, 2027, and January 31, 2028 plus one month is February 29, 2028.
  - ₱1.15 converts to 115 centavos, ₱0.29 to 29, and ₱800.50 to 80050, and an amount with a fraction of a centavo is rejected.
  - A new database connection reports WAL mode, full sync, `secure_delete`, and foreign keys on, and a foreign key violation is refused.
  - An audit row written inside a transaction disappears when the transaction rolls back.
  - Updating or deleting an audit row is refused by the database.
  - An audit row can be redacted only inside a transaction the erasure service flagged, and the same update without the flag is refused.
  - Reading an unregistered settings key is refused.
  - API responses carry the content security policy and no-store headers.
  - With a stored record dated after the current clock, a new record is refused while reads still succeed, and it is accepted again after the owner confirms the time.
  - An unknown `/api` route returns a JSON not-found error, and the site root serves the client page.
  - A request body that fails its schema returns a validation error naming the fields.
- **Verification:** The server starts over HTTPS with a mkcert certificate, and a phone on the LAN loads the placeholder page without a security warning.

### U3. Accounts, sessions, device pairing, permissions

- **Goal:** The owner sets up the system, staff sign in with their own accounts, and the door tablet pairs with a scan-only credential, with every permission enforced on the server.
- **Requirements:** R3, R4, R42, R49, R50, R51, R52, R54; F7.
- **Dependencies:** U2.
- **Files:** `packages/server/src/auth/setup.ts`, `packages/server/src/auth/sessions.ts`, `packages/server/src/auth/passwords.ts`, `packages/server/src/auth/csrf.ts`, `packages/server/src/auth/rate-limit.ts`, `packages/server/src/auth/one-time-codes.ts`, `packages/server/src/auth/guard.ts`, `packages/server/src/auth/devices.ts`, `packages/server/src/auth/staff.ts`, `packages/shared/src/roles.ts`, `packages/client/src/api.ts`, `packages/client/src/forms.tsx`, `packages/client/src/app/App.tsx`, `packages/client/src/app/AppShell.tsx`, `packages/client/src/app/screens.tsx`, `packages/client/src/app/app.css`, `packages/client/src/setup/SetupPage.tsx`, `packages/client/src/auth/LoginPage.tsx`, `packages/client/src/owner/StaffPage.tsx`, `packages/client/src/owner/DevicesPage.tsx`, `packages/client/src/door/PairPage.tsx`, `packages/server/src/auth/setup.test.ts`, `packages/server/src/auth/sessions.test.ts`, `packages/server/src/auth/one-time-codes.test.ts`, `packages/server/src/auth/devices.test.ts`, `packages/server/src/auth/permission-matrix.test.ts`, `packages/client/src/auth/LoginPage.test.tsx`, `packages/client/src/api.test.ts`, `packages/client/src/app/App.test.tsx`, `packages/client/src/app/AppShell.test.tsx`, `packages/client/src/owner/StaffPage.test.tsx`, `packages/client/src/owner/DevicesPage.test.tsx`, `packages/client/src/door/PairPage.test.tsx`, `packages/client/src/setup/SetupPage.test.tsx`
- **Approach:**
  1. Serve setup only while no owner exists, only to connections from the gym PC's own address, and only with the data-folder setup secret, per KTD5 (R49).
  2. Build sessions, password hashing, CSRF protection, stored rate limits, and one-time codes per KTD5, with the idle timeout read from settings (R52), counting only requests the user starts as activity so the open feed and automatic reloads never extend a session (KTD10).
  3. Let the owner add, disable, and reset staff, each with a unique sign-in name, keeping disabled accounts linked to their past records (R50).
  4. Pair and revoke the door tablet with one-time codes and a hashed device token in an `HttpOnly` cookie, and show each device's last scan time and address (R51).
  5. Declare roles on each route definition with `allow(...)` as its first handler, refuse to start the server while any route lacks one, and have the matrix test discover routes from the router and compare them to a written table of expected access (KTD6).
  6. Build the client navigation shell with the owner and staff screen groups and the KTD20 responsive convention, so every track adds its screens into it (KTD14). (U3d also built the screens for steps 1, 3, and 4. The door tablet's `/door`, and owner setup and recovery at `/setup` and `/recover`, sit outside the shell because they need no sign-in. Every request goes through `api.ts`, which sends the CSRF token, marks requests the user started for R52, and shows the sign-in screen when a session ends.)
- **Execution note:** ships as four pull requests: passwords and sessions; the route guard, permission matrix and staff accounts; device pairing; the client navigation shell.
- **Test scenarios:**
  - On an empty database with the setup secret, setup creates the owner and returns a recovery code, and a second setup attempt is refused.
  - There is exactly one owner account: no route can create a second one or give a staff account the owner role.
  - A setup request from another device on the LAN is refused, including one that spoofs a forwarded address or the Host header.
  - A setup request sent from another website's origin is refused, and one without the setup secret is refused.
  - A correct password starts a session, and the sixth wrong password within 15 minutes is rate-limited, including after a server restart.
  - A session idle past the timeout must sign in again on its next request.
  - A desk with an open feed and automatic reloads is still signed out once the idle timeout passes.
  - A disabled staff account cannot sign in, and its name still shows on a payment it recorded earlier.
  - Adding a staff account with a sign-in name already in use, including a disabled account's, is refused.
  - After the owner renames Lee to Lee Santos, a payment Lee recorded earlier still shows "Lee", and a new payment shows "Lee Santos". (Tested in U6, when payments exist; U3b tests that the rename reaches the account.)
  - The recovery code resets the owner password once on the gym PC, ends every owner session, and is refused on reuse.
  - The sixth wrong one-time code attempt is rate-limited, and an expired code is refused.
  - A valid pairing code returns a device token cookie, and a revoked tablet's next scan request is refused. (U3c tests the tablet's next request to its paired check; U5 adds the scan route.)
  - The permission matrix checks every discovered route against owner, staff, door device, member, and signed-out requests, and an app with a route that has no role declaration refuses to start. (U3b and U3c check owner, staff, door device, and signed-out; U18 adds members.)
  - Staff calls to change prices or plans, delete records, or manage accounts are refused (R4).
  - The door device's calls to any non-scan route are refused (R42, R54).
  - A cookie-authenticated write without a CSRF token is refused.
- **Verification:** On a fresh install the owner completes setup on the gym PC, adds a staff account, and pairs a tablet, and the permission matrix test passes.

### U4. Member registration, photos, consent, QR codes

- **Goal:** Staff register a member with a photo and consent, the owner can activate existing members with their carried-over expiry dates, and each member gets a printable, unguessable QR card.
- **Requirements:** R8, R9, R44, R53.
- **Dependencies:** U2, U3. The guarded photo route and the owner-only carried-over entry need sessions and the role guard.
- **Files:** `packages/server/src/members/members.routes.ts`, `packages/server/src/members/members.service.ts`, `packages/server/src/members/photos.ts`, `packages/server/src/members/codes.ts`, `packages/server/src/membership/ledger.ts`, `packages/server/src/db/record-columns.ts`, `packages/domain/src/membership/expiry.ts`, `packages/shared/src/members.ts`, `packages/client/src/desk/RegisterMemberPage.tsx`, `packages/client/src/owner/CarryOverExpiry.tsx`, `packages/client/src/print/MemberCard.tsx`, `packages/server/src/members/members.service.test.ts`, `packages/server/src/members/members.routes.test.ts`, `packages/server/src/members/photos.test.ts`, `packages/server/src/members/codes.test.ts`, `packages/server/src/membership/ledger.test.ts`, `packages/shared/src/members.test.ts`, `packages/domain/src/membership/expiry.test.ts`, `packages/client/src/desk/RegisterMemberPage.test.tsx` (U4a put the form rules in `packages/shared/src/members.ts`, next to `accounts.ts` and `setup.ts`, instead of a `schemas/` folder.)
- **Approach:**
  1. Store each member with a consent record that points to a versioned consent text (R8). (U4a: a Philippine mobile number is required and email is optional, a team decision the owner confirms before go-live. The consent texts and their version live in `packages/shared/src/members.ts`, and the server refuses a form that showed an older version. The local-only file is a second connection, not SQLite's `ATTACH`, because Drizzle can't name an attached file's tables; registration writes the gym rows first and the details last inside the gym transaction, so a failure saves nothing.)
  2. Accept photos up to a size cap, check the real file type from its content, then re-encode, resize, and save under a server-generated name, served only through a guarded route (KTD2, KTD6). (U4b: the cap is 10 MB, and JPEG, PNG, and WebP are accepted. `sharp` saves a new JPEG at most 600 pixels on a side, turned upright and with no metadata, so a phone's GPS location never reaches the disk. The request body is the picture's own bytes, so no file name is ever received. Photos go in `photos/online-backup/` or `photos/local-only/` by the member's newest backup answer, and U16 uploads only the first. The member row is marked before the file is written, so a power cut leaves a missing photo staff can replace, never a face no row points at. A member gets one photo here; replacing it is a U8 edit.)
  3. Issue a 128-bit random token per member as an SVG QR code (R53). (U4a: 32 upper-case hex characters, which fit a 25-by-25 QR code at error correction M, drawn by `uqr`, which has no dependencies.)
  4. Record owner-only carried-over expiry entries in the membership record, marked and audited, never counted as income, and limited to one non-voided entry per member (R44, KTD8). They let the thin working path have active members before U7 adds payments. U4 adds only the carried-over part of `packages/domain/src/membership/expiry.ts`; from Phase 3 the U7 owner owns that file. (U4c: `expiryDate` takes a `Ledger` object, so U7 adds renewals to it without changing callers, and `isActiveOn` counts the expiry day itself as active (R55). The owner may enter any real calendar day, including a past one, which just means the member has already expired. The route guard allows only the owner, the entry and its `carry_over` audit row save in one transaction, and the member's `expiresOn` is worked out on every read of `GET /api/members/:id`.)
  5. Add a print layout for credit-card-sized member cards. (U4d: the desk's "Register member" screen saves the member first, then takes the optional photo and shows the card, so a refused or skipped photo never undoes a registration. The owner's "Add existing member" screen is the same screen with the logbook expiry date added; staff never see it, and the server refuses the date from staff anyway. The card is 85.6 by 54 mm with the gym name, the QR picture from the guarded `qr.svg` route, and the name; printing hides everything else on the page. Each screen sends the result of its own check of the form, so every shared form rule must accept its own output: a blank email becomes none, and none is accepted again. A member page and member search come with the check-in units. The message for a PC clock that runs behind lives in `errorMessage`, so every screen that saves a record shows it.)
- **Execution note:** ships as four pull requests: registration, consent, and the QR code (U4a); photos (U4b); the owner's carried-over expiry (U4c); the desk screens and printable card (U4d).
- **Test scenarios:**
  - Registering with a photo and consent creates a member with a code and a stored photo.
  - Registering without a photo succeeds, and the member record has no photo.
  - Registering without consent to storing data on the gym PC is refused, and registering without backup or reminder consent succeeds and records each answer separately.
  - A member who declines the online backup has their name, contact details, and photo stored only in the local-only file, and the desk still shows them.
  - A renamed executable uploaded as a photo is refused, and a 12 MB image is refused.
  - A client-supplied photo file name containing `../` has no effect on where the file is saved.
  - A photo request without a session is refused.
  - 10,000 generated codes are all distinct, and none contains the member's ID or name.
  - An owner carried-over expiry of October 30 makes the member active through October 30 and writes an audit row.
  - A second carried-over entry for the same member is refused, and a staff attempt to enter one is refused.
- **Verification:** Staff register a test member at the desk and print a card whose QR code a phone camera reads.

### U5. Check-in service, desk check-in, live desk feed

- **Goal:** The check-in rules, the scan and desk check-in contract, and the live desk feed are fixed before the parallel tracks build on them.
- **Requirements:** R14, R15, R16, R17, R18, R54, R57, R58; F1; AE1, AE2, AE15.
- **Dependencies:** U3, U4.
- **Files:** `packages/domain/src/checkins/rules.ts`, `packages/server/src/checkins/checkin.routes.ts`, `packages/server/src/checkins/checkin.service.ts`, `packages/server/src/checkins/rejections.ts`, `packages/server/src/events/desk-feed.ts`, `packages/client/src/desk/DoorFeed.tsx`, `packages/client/src/desk/CheckInByName.tsx`, `packages/domain/src/checkins/rules.test.ts`, `packages/server/src/checkins/checkin.service.test.ts`, `packages/server/src/checkins/checkin.routes.test.ts`, `packages/server/src/events/desk-feed.test.ts`
- **Approach:**
  1. Fix the check-in record shape: kind, member or pass, the KTD7 time columns, and the link to an overridden rejection (KTD8). Add a `door_events` table whose one monotonic ID covers accepted check-ins and rejected scans alike, written in the same transaction as each, and use it as the feed's event ID and resume point (KTD10). (U5a: the foundation migration already made `check_ins`, `rejections`, and `door_events`. U5a's one migration, `0004_checkin_overrides`, adds a unique rule so one stored rejection lets at most one person in: a double click on "Check in anyway", or two desks at once, can't count one visit twice. The rejection reasons moved to `packages/shared/src/checkins.ts`, so the door and desk screens can name them.)
  2. Resolve each device scan in one transaction using the KTD8 rules, as the scan diagram shows, leaving the day-pass branch for U9. Declare the scan route `allow("door")`, rate-limit it per device, and record the device's last scan time and address in the `devices` columns U3c added (KTD5). (U5a: the rules are pure functions in `packages/domain/src/checkins/rules.ts`; `checkInRefusal` asks "expired?" first, as the scan diagram does, then "scan already used today?" for anything but an override. The server asks and saves inside one transaction, and nothing else runs in between, so a door scan and a desk check-in at the same moment give one check-in and one "already used today" (AE15); the database's once-per-day rule backs that up. A scanned value has spaces and line ends dropped and lower case read as upper case, because a keyboard-style scanner may add them. The limit is 30 scans a minute per tablet, counted whether accepted or not; `takeTry` now takes a limit, and sign-ins keep 5 per 15 minutes. The address is the connection's own, never a forwarded header.)
  3. Store each rejection with its checked, shortened scanned value (KTD10, R58). (U5a: "checked" means only plain letters, digits, spaces, and punctuation; anything else stores no value. "Shortened" is the first 12 characters, too few to be a working code. HTML is kept as typed characters, for screens to show as text.)
  4. Build desk check-in by name for active members only: scan-using when it is the day's first, an override when linked to a stored rejection (R16, R18). (U5a: two routes. `POST /api/check-ins` takes a member picked from `GET /api/members?name=`, which searches both database files and ignores case, and uses up the day's scan. When the scan is already used, staff press "Check in anyway" on the door's rejection, `POST /api/check-ins/overrides`, so every override points at a stored rejection and the report can show why (R28). Only a same-day "already used today" rejection can be overridden; an expired member renews first. Overrides get an `override` audit row. A member whose scan is used who comes straight to the desk is sent to scan at the door first, which gives the override its rejection.)
  5. Serve the KTD10 feed behind the session guard, with resume by door-event ID and the paused sign-in prompt when the session ends. (U5b: `GET /api/desk-feed` is a Server-Sent Events stream for owner and staff. Each event's ID is its door-event ID, so a desk that reconnects, or the browser reconnecting by itself, says the last ID it saw and gets exactly the scans after it, in order; `GET /api/desk-feed/today` gives the day so far when the screen opens or the server restarts. The server tells every open feed about a scan only after the scan's transaction is saved, and each feed then reads what is new from the database, so the live path and the resume path are the same code. The feed never counts as activity, and it checks its session on every scan and every 15 seconds; once the session times out or the account is disabled, it sends `signed_out` and closes. The shell then shows its sign-in screen with "Door results are paused", whoever signs in next takes over the desk, and the feed marks the scans that arrived meanwhile. The desk gets the member ID and loads the photo through the guarded photo route; a scanned value is shown only as text. The desk screens are "Door feed", with "Check in anyway" on an already-used rejection, and "Check in by name", which disables the button for an expired member.)
  6. Return only the name, this scan's photo, the result, and the reason to the door (R14). (U5a: the photo travels inside the answer as a `data:` picture, since the tablet may not open photo routes (R42), so the content security policy now allows `img-src 'self' data:`. A picture can't run code or send data anywhere. The answer is always 200 with `accepted` and `reason`: a refusal is a normal result, not an error.)
  7. Provide the check-in void and back-entry operations against the KTD19 entry context, so U12 and U13 orchestrate them instead of building them inside another owner's service. (U5a: built on U6's `entry-context.ts`. There is no separate back-entry function: `checkInAtDesk` takes an entry context, so the desk passes a normal one and U13's outage screen passes an after-outage one. The rules then ask about the day on the paper log, the window refusals throw as in U6, and an after-outage check-in gets its `back_entry` audit row. `voidCheckIn` works like `voidPayment`: it changes only a check-in not yet voided and writes a `void` audit row with the reason. Neither has a route yet; U12 and U13 add them.)
- **Execution note:** Implement the check-in rules test-first, starting with the AE1 and AE15 cases, since every track depends on them. Ships as two pull requests: the check-in service, its routes, and member search (U5a, steps 1 to 4, 6, and 7, stacked on U6 because it uses U6's entry context); then the live desk feed and the desk screens (U5b, step 5).
- **Test scenarios:**
  - Covers AE1. With the unique rule in place, a 6:00 AM scan is accepted, a 6:00 PM scan is rejected as already used today, and a desk override linked to that rejection is accepted with the staff account recorded.
  - Covers AE2. An accepted scan sends the member's photo to both the door result and the desk feed.
  - Covers AE15. Two scan-using check-ins for the same member submitted at the same moment produce exactly one accepted check-in.
  - A desk check-in for a member with no check-in yet today uses up the scan, and their later door scan is rejected.
  - An expired member's scan is rejected with the renew-at-desk reason, and a desk check-in by name for that member is refused.
  - An unknown token is rejected as an invalid code, and the stored rejection holds only a shortened value.
  - A scanned value containing HTML appears as plain text in the desk feed.
  - A scan at 11:59:59 PM Manila time and another at 12:00:01 AM the next day are both accepted.
  - A scan request without a device token is refused, and a scan response contains no contact details or member ID.
  - Signed-out, door device, and member requests to the feed are refused, and disabling a staff account closes its open feed.
  - When the desk session times out, the desk shows the paused sign-in prompt, and after signing in it highlights the scans that arrived meanwhile.
  - A desk that reconnects with its last door-event ID receives the accepted and rejected scans it missed, in order and without duplicates, and after a server restart it reloads today's rejections.
  - A back-entered check-in keeps its original time and Manila date, and voiding a scan-using check-in frees that day's scan.
- **Verification:** With simulated scan requests, the desk screen shows each result within about two seconds, and staff complete an override from a stored rejection.

### U6. Payments core and entry contract

- **Goal:** One payment service records every peso the gym takes, with its method, reference number, staff account, and entry context, for memberships, day passes, and sales alike.
- **Requirements:** R27, R48.
- **Dependencies:** U3.
- **Files:** `packages/server/src/payments/payments.service.ts`, `packages/server/src/payments/payments.routes.ts`, `packages/server/src/payments/entry-context.ts`, `packages/shared/src/schemas/payment.ts`, `packages/server/src/payments/payments.service.test.ts`, `packages/server/src/payments/entry-context.test.ts`, `packages/server/src/payments/payments.routes.test.ts` (U6 put the payment form rule in `packages/shared/src/payments.ts`, next to `members.ts`, instead of a `schemas/` folder, as U4a did.)
- **Approach:**
  1. Store each payment with its kind, amount in centavos, method, reference number, staff account, and the KTD7 time and voided columns. (U6: the foundation migration already made this table, its reference index, and its clock guard, so U6 adds no migration. The three method names moved to `packages/shared/src/payments.ts`, so the forms and the table use the same list. Staff never type an amount: the server takes it from the plan, the day-pass price, or the sale, so `paymentSchema` holds only the method and reference, and U7, U9, and U10 add their fields with `paymentSchema.safeExtend`, which keeps its rules.)
  2. Expose one payment function that runs inside the caller's transaction with a KTD19 entry context, checking the R48 window there. (U6: the entry context lives in `entry-context.ts` and says nothing about payments, so check-ins, renewals, day passes, sales, and stock use the same one. A normal entry may be at most 5 minutes old; staff may back-enter 24 hours, and the owner has no limit; nothing may be in the future. The Manila date comes from the original time. `entryColumns` checks the window and fills the record columns, and throws a refusal the route answers on its own: 403 `entry_needs_owner`, or 422 `entry_needs_after_outage` or `entry_in_future`. `entryRefusal` checks without saving, for U13's refused back-entries. Every after-outage record gets a `back_entry` audit row. `recordPayment` refuses to run outside a transaction, and every refusal throws, so what the caller saved first is rolled back too. A zero amount is refused, so a free plan or a free item must save no payment; U7 and U10 decide that.)
  3. Normalize e-wallet reference numbers by removing every space and ignoring case before checking that they are not already on file among non-voided payments, so staff can void a mistyped payment and enter the same transfer again (schema session, block 4). (U6: the unique index decides, so two desks sending the same transfer at once can't both save it, and the answer is 409 `reference_on_file`. The same number under GCash and Maya counts as on file. A reference may hold only letters, digits, and spaces, because the database check strips only plain spaces: a tab or an invisible character pasted from a receipt would make the same transfer look new.)
  4. Provide the payment void operation that owning services call when they void what was paid for (KTD19). (U6: `voidPayment` changes only a payment not yet voided, so a second void does nothing, and writes a `void` audit row with the reason. There is no route that records or voids a payment on its own: each payment pays for something, and the routes of U7, U9, U10, and U12 call these inside their own transaction. U6's one route, `GET /api/payments?date=`, lists a Manila day's payments with method, reference, and staff name for owner and staff.)
- **Test scenarios:**
  - A ₱800 cash payment is stored as 80000 centavos with the staff account.
  - An e-wallet payment without a reference number is refused.
  - An e-wallet reference already on file is refused, including when it differs only by case or spaces.
  - A zero or negative amount is refused.
  - A normal entry whose original time is more than a few minutes before now is refused; older times need an after-outage entry.
  - A staff after-outage payment from 30 hours ago is refused, and the owner's is accepted.
  - A payment recorded inside a caller's transaction disappears when that transaction rolls back.
- **Verification:** A staff member records cash and GCash payments, and both show with method, reference, and staff name.

### U7. Plans, renewals, and expiry dating

- **Goal:** The owner defines plans, staff renew members, and every member's expiry and status color follow the dating rules exactly.
- **Requirements:** R6, R7, R10, R11, R12, R47, R55, R60; F3; AE3, AE4, AE14, AE16.
- **Dependencies:** U4, U6.
- **Files:** `packages/server/src/plans/plans.routes.ts`, `packages/server/src/plans/plans.service.ts`, `packages/server/src/membership/ledger.ts`, `packages/server/src/membership/renewals.routes.ts`, `packages/domain/src/membership/expiry.ts`, `packages/domain/src/membership/status.ts`, `packages/domain/src/reports/membership-section.ts`, `packages/shared/src/schemas/plan.ts`, `packages/client/src/owner/PlansPage.tsx`, `packages/client/src/desk/RenewPage.tsx`, `packages/client/src/desk/MemberList.tsx`, `packages/client/src/desk/ExpiringSoon.tsx`, `packages/server/src/plans/plans.service.test.ts`, `packages/domain/src/membership/expiry.test.ts`, `packages/server/src/membership/renewals.routes.test.ts`, `packages/client/src/desk/MemberList.test.tsx` (U7a put the plan, price, renewal, and status rules in `packages/shared/src/plans.ts` instead of a `schemas/` folder, as U4a and U6 did, and added `packages/domain/src/membership/ledgers.ts` for the ledger query.)
- **Approach:**
  1. Store plans with a price in centavos, a length in days or months, and a retired flag, and register the day-pass price setting (R6, R60, KTD18). (U7a: the foundation migration already made the plans and renewals tables, so U7 adds no migration. A price is typed as pesos text and stays text through `priceSchema` in `packages/shared/src/plans.ts`, which the server turns into centavos with `pesosToCentavos`, so a screen's checked form is checked again the same way; it must be more than ₱0 and at most ₱999,999.99. A free plan is refused because a payment can't be ₱0 (U6) and `renewals.payment_id` must point at one; allowing free plans would mean making that column nullable, a table rebuild that would also drop the renewals clock-guard trigger, so it waits until the owner asks for one. Editing a plan sends its whole form with the `retired` flag; there is no delete. Two active plans can't share a name, so bringing back a retired plan whose name a new plan took is refused with 409 `name_taken`. Plan edits have no audit row, since each renewal keeps its own copy (R7). The day-pass price is the setting `plans.dayPassPriceCentavos`, ₱80 until the owner sets it, exported as `dayPassPrice` from `packages/server/src/plans/plans.service.ts` for U9; the owner sets it at `PATCH /api/plans/day-pass-price`, and staff can read it.)
  2. Save each renewal through the U6 entry contract with required snapshot columns for plan length, unit, and price, created in the first migration because they cannot be backfilled (R7). (U7a: `renewMember` in `packages/server/src/membership/ledger.ts` takes a KTD19 entry context and saves the payment and the renewal in one transaction; a normal context comes from `POST /api/renewals`, and an after-outage context is U13's back-entry, which writes a `back_entry` audit row for the payment and one for the renewal. The amount is the plan's price at that moment, never sent by the screen. A retired plan is refused with 409 `plan_retired`. `voidRenewal` voids the renewal and its payment together, each with a `void` audit row, and a second void does nothing; it has no route yet, since U12's corrections screen calls it.)
  3. Extend the domain expiry replay with non-voided membership payments per KTD8, the month-addition runs from KTD7, and the expiry diagram. (U7a: `Ledger` gained `renewals`, each with its id, original time, Manila date, and copied plan length and unit, and `expiryDate` sorts them itself, so the same records always give the same date. A run is its start day plus the months added since; a carried-over date, a late renewal, a member's first renewal, and a plan in days each start a new one. A renewal counts only while both it and its payment are not voided, so voiding either one moves later expiries (AE11). The ledger query moved from the server to `packages/domain/src/membership/ledgers.ts` (`ledgersOf`), as KTD16 places read queries, and takes any Drizzle connection, so U17's publish job can use it.)
  4. Compute the status color and the expiring-soon list from the replayed expiry and a given Manila date that defaults to today, so U11 can reproduce what an earlier day showed, and show a status word (Active, Expiring soon, Expired) beside every color so status never depends on color alone (R10, R12). (U7a: `statusOn` in `packages/domain/src/membership/status.ts` takes the expiry and the day; the status names, their words, and the 7 days live in `packages/shared/src/plans.ts`, because the client may import only `shared`. A member who has never been active shows as Expired, since the door treats them the same way. `ledgersOf` with `asOf` keeps only members registered and entries dated on or before that day, so an earlier day's list matches what it showed. `GET /api/members?date=` lists every member with their expiry and status, today when the date is left out, and `GET /api/members/:id` now includes the status too. It is the same route as U5's check-in search: with `?name=` it answers U5's search, at most 20 members, now with each one's status as well, and without a name it answers the whole list.) (U7b: the desk gets "Members", "Expiring soon", and "Renew" screens, and the owner gets "Plans and prices". Each status shows as a colored dot followed by its word. The expiring-soon screen is the member list cut to expiring members, soonest first, so both read the same `GET /api/members`. The member list's Renew link opens `/desk/renew?member=12`; the Renew screen offers only active plans and shows the reference box only for GCash and Maya. A member search for check-in still comes with U5.)
  5. Provide the membership section of the daily report as a domain query for U11, and the renewal void and back-entry operations against the KTD19 entry context. (U7a: `membershipSection(gym, date)` in `packages/domain/src/reports/membership-section.ts` gives the day's non-voided renewals with method, reference, entry mode, and staff name, their income total, and the members expiring soon that day by id. It holds no names, because they may be in the local-only file; U11 adds them. Its tests are in `packages/server/src/membership/membership-section.test.ts`, because the domain package has no database to test with.)
- **Execution note:** ships as two pull requests: the shared rules, expiry replay, plans, renewals, member list, and report section (U7a, `feat/u7a-plans-renewals`); and the Plans, Renew, member list, and expiring-soon screens (U7b, `feat/u7b-plan-screens`, stacked on U7a).
- **Test scenarios:**
  - Covers AE3. With expiry on September 30, a renewal on September 25 gives October 30, and a renewal on October 5 instead gives November 5.
  - Covers AE4. On September 15, an expiry of September 22 shows expiring soon, and September 23 shows active.
  - Covers AE14. With expiry on January 31, 2027, a renewal on January 30 gives February 28, 2027.
  - Covers AE16. After a January 31, 2027 expiry renews on time to February 28, 2027, a second on-time renewal gives March 31, 2027.
  - A late renewal starts a new run: with expiry on January 31, 2027, a renewal on March 5 gives April 5, and the next on-time renewal gives May 5.
  - The expiring-soon list asked for an earlier date matches what that date showed, not today's.
  - A renewal paid on the expiry date itself extends from that date.
  - A member whose expiry was yesterday shows expired today.
  - Two renewals with the same original time replay in row order, and replaying the same records twice gives the same expiry.
  - After the owner raises a plan's price or lengthens it, an existing member's expiry and past renewal amounts are unchanged, and only later renewals use the new values.
  - A retired plan is not offered for new renewals, and existing members on it keep their dates.
  - A staff attempt to create or edit a plan is refused.
- **Verification:** A staff member renews a test member, and the member list color, the expiring-soon list, and the next door scan all reflect the new expiry.

### U8. Member edits, code replacement, erasure

- **Goal:** Member details stay correct and private: staff fix contact details and photos, lost or shared codes get replaced, and the owner can erase a former member completely.
- **Requirements:** R9, R59, R62.
- **Dependencies:** U7.
- **Files:** `packages/server/src/members/member-edits.ts`, `packages/server/src/members/erasure.ts`, `packages/client/src/desk/MemberProfile.tsx`, `packages/client/src/owner/EraseMember.tsx`, `packages/server/src/members/member-edits.test.ts`, `packages/server/src/members/erasure.test.ts` (U8: also `packages/client/src/owner/MemberCodesPage.tsx` and `packages/client/src/auth/signed-in.ts`. The member page is `/desk/members/:id`, opened by clicking a name in the member list. A screen entry with `inMenu: false` has a route but no menu link. The page shows the name box and the erase form only to the owner. It learns the role from `SignedInContext`, which the shell provides around every screen.)
- **Approach:**
  1. Let staff edit contact details and photos and the owner edit names, recording before-and-after values in the personal-values audit table (R59, KTD9). (U8: `PATCH /api/members/:id` changes only the fields sent, and staff get 403 `name_needs_owner` for a new name. Each changed field gets a `member_edit` audit row with its old and new value. The `audit_log` row holds who and when and no values. The row is filed under the day of the edit, so a phone change never marks an old day's report as changed after closing. A member who declined the online backup has their values in the local-only file's own `audit_personal_values`, which has the same triggers. That table is U8's one local-only migration, `0001_local_audit_values`, so their values never reach the file Litestream copies (KTD13). `POST /:id/photo` now also replaces a photo and logs both file names. Photo file names start with the member's id, and the new file is written before the row points at it. A power cut can then leave an extra file but never a missing photo, and erasure still finds every file. `POST /:id/consents` records a change of mind as a new consent row. A new backup answer moves the details and the photo to the other file and folder. Going local-only, they leave the gym file before the "no" is saved, and the member's audit values are copied to the local-only file and blanked in the gym file under the erasure flag. Going back online, those old values stay local-only; anything reading an audit row's values reads both files by `audit_log` id.)
  2. Replace a member's code with a new random token and invalidate the old one, and let the owner replace every member's code at once if the online copy is ever exposed (R9). (U8: `POST /:id/code` is for owner and staff, and `POST /api/members/codes` for the owner only, on the "Member codes" screen. It replaces every member who isn't erased, expired members too, since an old card is still a key once they renew. Neither code is written to the audit log: the old one is useless and the new one is a secret. The card screen asks for `qr.svg?v=` with a new number, so the browser shows the new code.)
  3. Erase in one transaction:
     - Remove the name, contact details, photo file, and code.
     - Redact the member's personal audit values and clear their code from stored rejections.
     - Keep payments and check-ins attached to an anonymous placeholder (R62).
     - Queue the bucket photo deletion for U16 and the online purge for U19.
     (U8: `POST /:id/erasure` is owner only and needs a reason, which goes in the `erase` audit row. One flagged gym transaction marks the member erased, empties the code, redacts their values, and blanks the `scanned_value` of rejections linked to them. A refused scan of an already replaced code matched nobody, so it can't be traced to them and stays. The details are deleted from both files, and the local-only values are redacted under the same flag on that connection. Every photo file named for them goes from both folders last; if any step fails, the gym changes roll back and the owner tries again. Nothing is queued. U16 must delete bucket photos whose file is gone from `photos/online-backup`, which also covers replaced photos and withdrawn backups. U17's publish job builds each copy from scratch without erased members, and U19 purges send-log rows of members missing from the newest copy. Past reports keep their renewals, income, payments, and check-ins. An erased member drops out of an earlier day's expiring-soon list. Old values can stay in the database file until SQLite's next automatic checkpoint, and in Litestream snapshots for 14 days (KTD13). The scenario "online sign-in stops working" belongs to U17, since member passwords don't exist yet.)
- **Test scenarios:**
  - A staff phone-number change is saved, and the personal-values table holds the old and new numbers.
  - A staff name change is refused, and an owner name change is saved and audited.
  - After a code replacement the new card prints, and scanning the old code is rejected as invalid.
  - A bulk code replacement gives every active member a new code, and every old code is rejected at the door.
  - After an erasure, the member's online sign-in stops working once the next published copy arrives.
  - After an erasure, searching every text column in the database finds none of the member's personal values, and the photo file is gone.
  - After an erasure, the daily report totals for the member's past days are unchanged.
  - A staff attempt to erase a member is refused.
- **Verification:** The owner erases a test member, and earlier daily reports still balance to the same totals.

### U9. Walk-in day passes

- **Goal:** Walk-ins pay at the desk, get a one-day pass, and scan in once, with same-day re-entry handled at the desk.
- **Requirements:** R19, R20, R21, R53; F2; AE5.
- **Dependencies:** U5, U6.
- **Files:** `packages/server/src/walkins/daypass.service.ts`, `packages/server/src/walkins/daypass.routes.ts`, `packages/server/src/checkins/checkin.service.ts`, `packages/domain/src/reports/walkin-section.ts`, `packages/client/src/desk/SellDayPass.tsx`, `packages/client/src/print/DayPassSlip.tsx`, `packages/server/src/walkins/daypass.service.test.ts`, `packages/server/src/checkins/daypass-checkin.test.ts`
- **Approach:**
  1. Record the day-pass payment through the U6 entry contract at the price from settings, and issue a 128-bit pass token valid for that Manila date (R19, R53, KTD18). (U9: the foundation migration already made `day_passes` and the pass rules on `check_ins`, so U9 adds no migration. `sellDayPass` saves the payment through `recordPayment` and the pass in one transaction, so there is never a pass nobody paid for. `POST /api/day-passes` takes only `paymentSchema`, the method and reference, since there are no other fields; the server charges the owner's price, and the payment keeps that amount, so a new price changes only later passes. The price setting is U7's `dayPassPrice` (`plans.dayPassPriceCentavos`, ₱80 at first), and the "Sell day pass" screen reads it from U7's `GET /api/plans/day-pass-price`, which staff may read and only the owner may change. The screen's "Paid by" box is the Renew screen's, and the method names moved to `METHOD_WORDS` in `packages/client/src/forms.tsx` so both share them. The token has a member code's form, 32 upper-case hex characters, so the door reads both the same way; `GET /api/day-passes/:id/qr.svg` draws it, and the token itself never reaches the screen. The "Sell day pass" desk screen shows the slip to print, or for the walk-in to photograph with their phone.)
  2. Fill in the day-pass branch of the U5 scan transaction with the one-entry-per-pass rule, and let staff re-admit the holder at the desk that same day without counting it (R20, KTD8). (U9: the rule is `dayPassRefusal` in `packages/domain/src/checkins/rules.ts`, beside `checkInRefusal`. A pass is "not valid" on any day but the one it was bought on, once voided, and at the door after its one entry; the database's one-entry-per-pass rule backs that up. A pass whose payment alone was voided counts as voided too (R47). A scanned code no member has is looked up as a pass, then refused as an invalid code. Re-admission works like a member's second visit: the walk-in scans again, the door refuses the pass, and staff press "Check in anyway" on that rejection in the door feed, so every re-admission points at a stored rejection, names the staff account, and gets an `override` audit row. It is refused on any later day, or for a voided pass. The desk feed now says `dayPass` on each event and shows "Day pass" in place of a name; the door's answer is unchanged, with no name for a pass.)
  3. Provide the day-pass void and back-entry operations (KTD19) and the walk-in report section query for U11 (R21). (U9: `voidDayPass` voids the pass and its payment together, each with a `void` audit row, and keeps the pass's entries, since the walk-in did go in. There is no separate back-entry function: `sellDayPass` takes an entry context, as `checkInAtDesk` does, so U13 passes an after-outage one and the pass counts on the paper log's day with a `back_entry` audit row. A back-entered pass records no door entry, because the walk-in went in while the system was down, and the schema allows only door entries and desk re-admissions for passes. Neither operation has a route yet; U12 and U13 add them, owner-only for the void. `walkInSection` in `packages/domain/src/reports/walkin-section.ts` lists a day's non-voided passes with payment, method, reference, seller, door entry time, and each re-admission, plus the day's day-pass income.)
- **Test scenarios:**
  - Covers AE5. A pass bought on September 15 is rejected on its second scan that day and on September 16.
  - A pass's first scan on its purchase date is accepted, and the desk feed labels it a day pass.
  - Desk re-admission of the holder later that day is accepted and recorded against the pass and staff account.
  - Desk re-admission on the next day is refused.
  - A day pass paid by e-wallet with a reference number already on file is refused.
- **Verification:** A staff member sells and prints a pass, the walk-in scans in once, and the report data lists the payment and the entry.

### U10. Products, stock, shakes, sales

- **Goal:** Staff ring up sealed products and shakes with add-ons, stock counts move with every sale, void, and restock, and warnings appear before shelves run empty.
- **Requirements:** R22, R23, R24, R25, R26, R63; F4; AE6.
- **Dependencies:** U6.
- **Files:** `packages/server/src/sales/products.service.ts`, `packages/server/src/sales/sales.service.ts`, `packages/server/src/sales/sales.routes.ts`, `packages/server/src/stock/stock-movements.ts`, `packages/server/src/stock/restock.service.ts`, `packages/domain/src/reports/sales-section.ts`, `packages/shared/src/schemas/sale.ts`, `packages/client/src/desk/SalePage.tsx`, `packages/client/src/owner/ProductsPage.tsx`, `packages/client/src/owner/RestockPage.tsx`, `packages/server/src/sales/sales.service.test.ts`, `packages/server/src/stock/stock-movements.test.ts`, `packages/client/src/desk/SalePage.test.tsx` (U10a: the form rules went in `packages/shared/src/sales.ts`, next to `payments.ts`, as U6 did, and the server has one `sales.routes.ts` mounted at `/api/sales` for sales, products, add-ons, restocks, and stock corrections, so `app.ts` gains one line. U10a also added `sales.routes.test.ts`. Execution note: U10 is split into two stacked pull requests: U10a, `feat/u10a-sales-stock`, holds the shared rules, the domain queries, and the server; U10b, `feat/u10b-sales-screens`, holds the three screens.)
- **Approach:**
  1. Keep sealed items with a stock count and low-stock level, and shakes and coaching as menu items, shakes with priced add-ons (R22, R24). The sales screen is a catalog of item tiles that staff tap to add, so a sale takes a few taps and no typing. (U10a: the foundation migration already made every table, so U10a adds no migration. The product kinds and the correction reasons moved to `packages/shared/src/sales.ts`, like the payment methods in U6, so the owner's forms and the tables use the same lists. A new shelf item starts at 0 in stock, which is the sum of no movements, and the owner's first restock adds the stock. A product's kind never changes after it is added, so a shelf item keeps its stock history. Prices and the amount paid on a restock use U7's `priceSchema`, so they are more than ₱0; they are typed as pesos and stay text in the form, and the server turns them into centavos with `pesosToCentavos`, so the screen can send its own checked form and the server checks it again the same way. One rule, `stockWarning` in shared, decides the warnings for the sale screen and the report: out of stock at 0 or below, low stock at or under the owner's level.) (U10b: the screens are Sell at `/desk/sell`, and Products at `/owner/products` and Stock at `/owner/stock`, which holds restocks, corrections, and the purchase history. Tapping a drink again adds one more to its line, and tapping a shake adds a new line, so two shakes can have different add-ons. A coaching line picks its member with U5's search by name (`GET /api/members?name=`): staff type part of the name, and each result shows the name and status word, so an expired member is visible before picking. The sale sends the picked member's id, and staff can change it before recording.)
  2. Record every stock change as a movement record carrying its Manila date, and update the count in the same transaction as the movement, so the stock level on an earlier day can be recomputed for U11. (U10a: `moveStock` in `stock-movements.ts` is the only code that changes a count. It saves the movement and adds its change to the count in one statement, inside the caller's transaction. `stockOn` in `packages/domain/src/reports/sales-section.ts` adds up each shelf item's movements up to a Manila date.)
  3. Record a sale's line items and add-ons with price snapshots, its U6 payment, and its stock movements in one transaction, leaving shake ingredients untouched (R25). (U10a: the server works out every line's price from the product and add-on prices, so staff never type an amount. A line costs its quantity times its price plus its add-ons, and `lineTotalCentavos` in `packages/shared/src/sales.ts` does that sum for the payment, the report, and the sale screen, so all three always agree. A sale where every item is free is refused with `sale_total_zero`: U6 refuses a zero payment, and every sale row needs a payment. Making the payment optional would mean rebuilding the sales table, which drops its clock guard trigger. The owner's forms refuse a price of ₱0, but the database allows one, so the sale checks the total too. A coaching line needs a member who isn't erased, `member_required` or `member_not_found` otherwise. A retired product or add-on, or add-ons on an item that takes none, is refused, and every refusal rolls back the whole sale, its payment included.)
  4. Let stock drop below zero when an item already at zero sells, shown as out of stock, so the next restock lands on the correct count (R23).
  5. Provide owner-only stock count corrections that record the difference as a correction movement with its reason (R63). (U10a: the correction is a normal entry at the time the owner counts, with an audit row `correct` that holds the counts before and after and the reason. A count that already matches saves nothing.)
  6. Provide sale void, sale back-entry, restock, and restock void operations against the KTD19 entry context. A void applies only when it changes exactly one not-yet-voided row, which makes a repeated void harmless. (U10a: `recordSale` and `recordRestock` take any entry context, so the back-entry is the same function with an after-outage context; U13 builds its routes. `voidSale` and `voidRestock` have no route yet; U12's corrections route calls them and checks that only the owner voids. Each opens its own transaction, which becomes a savepoint inside the caller's. A void movement takes the original movement's time and Manila date, and its entered time and account say who voided it and when, so the day the stock moved is worked out again (R61), and U11 reads the audit row's action time for the changed-after-closing marker. `voids_movement_id` is unique, so a movement can be voided only once. A back-entered sale gets one `back_entry` audit row for the sale and one for its payment; its lines and stock movements take the sale's time and mode.)
  7. Provide the sales section query for U11. (U10a: `salesSection(db, manilaDate)` returns each product's quantity and takings for the day, add-ons included and voided sales left out, their total, and the shelf items low or out of stock at the end of that day. It uses each item's low-stock level and retired flag as they are now, not as they were that day. U11 gets the cash and e-wallet split from the payments. `coachingSessionsOf(db, memberId)` lists a member's coaching sessions by date for U18's online view. Both take U7's `GymReader`, any synchronous Drizzle database, so the publish job can run them too.)
- **Test scenarios:**
  - Covers AE6. With 6 in stock and a low-stock level of 5, selling one leaves 5 and shows the low-stock warning.
  - A shake with banana and egg plus an energy drink records both add-ons, totals all prices, lowers energy-drink stock by one, and changes no ingredient stock.
  - Selling an item already at zero records the sale, shows stock at -1 with the out-of-stock warning, and a restock of 10 then shows 9.
  - Every product's stock count equals the sum of its movement records.
  - Stock as of an earlier date comes from the movements up to that date, not from today's count.
  - Voiding the same sale twice restores stock only once.
  - Voiding a restock lowers the count by its quantity.
  - A staff attempt to record a restock is refused.
  - A restock saved without the amount paid is accepted, and one with it shows that cost in the purchase history.
  - Correcting a count of 8 to 6 with the reason "breakage" records a movement of -2 with that reason, the owner's name, and the time, and the count still equals the sum of its movements.
  - A staff attempt to correct a stock count is refused.
  - A coaching sale without a member is refused, and the member's online view lists the coaching session on its date.
  - After a price change, earlier sale totals are unchanged.
- **Verification:** A staff member rings up the F4 sale at the desk, and the stock count and warnings update on screen.

### U11. Daily report

- **Goal:** The owner reconciles each day from one report whose numbers always match the underlying records, even after late changes.
- **Requirements:** R21, R28, R44, R61; F5.
- **Dependencies:** U7, U9, U10.
- **Files:** `packages/domain/src/reports/daily-report.ts`, `packages/server/src/reports/reports.routes.ts`, `packages/client/src/owner/DailyReportPage.tsx`, `packages/domain/src/reports/daily-report.test.ts`, `packages/client/src/owner/DailyReportPage.test.tsx` (U11: the screen is `packages/client/src/desk/DailyReportPage.tsx`, because staff see it too, as step 2 explains. The report's tests are in `packages/server/src/reports/daily-report.test.ts`, because the domain package has no database to test with, as U7 found. U11 also added `packages/server/src/reports/reports.service.ts` for the closing time and the names, `packages/domain/src/reports/payments-section.ts`, and `reports.routes.test.ts`.)
- **Approach:**
  1. Assemble the report for a stored Manila date from the section queries each track provides, never from stored totals, so corrections and back-entries recalculate it automatically (R61). Every section query takes that date, including members expiring soon and low-stock items, so reopening an old report shows what that day showed rather than today's lists. (U11: `dailyReport(gym, date, closingTime)` in the domain calls U7's `membershipSection`, U9's `walkInSection`, and U10's `salesSection`, and reads the check-ins and the audit log itself. U6's `paymentsOn` moved from the server into `packages/domain/src/reports/payments-section.ts`, as U7 moved the ledger query, so the report can read it; the desk's payment list uses the same function. The domain holds no names, since they may be in the local-only file, so `dailyReportWithNames` on the server adds them by member id with U7's `listMembers` for that day, which reads both files. A member erased since shows as "Erased member", and their payments and visits still count, so the day's totals don't change. U11 adds no migration.)
  2. Include every section listed in R28, leaving carried-over expiry entries out of income (R44). (U11: one route, `GET /api/reports/daily?date=`, for owner and staff, because R21 says staff track walk-in payments with it and staff already see the day's payments through U6's `GET /api/payments`; the door tablet never sees it. The parts are the takings (cash, e-wallet, total: what the drawer and the GCash and Maya history should hold), the income (memberships, day passes, products and shakes), the renewals, the sales by product, check-in counts (all visits, members, walk-ins, at the door, by name at the desk, and let in anyway), each desk check-in with its staff account and the rejection it overrode, each walk-in's payment, door entry, and re-admissions, each e-wallet payment with its reference and staff account, the records entered after an outage, the back-entries the R48 window refused (for U13's AE13), the members expiring soon, and the low-stock items. A voided payment counts nowhere. "Entered after an outage" lists check-ins, renewals, day passes, and sales typed in from the paper log; their payments aren't listed again, and back-entered restocks are left out, since R46 names only check-ins, payments, and sales. The screen, "Daily report" at `/desk/daily-report`, opens on today with a date box for any other day. Each part is a `<details>`, side by side on wide screens and stacked on phones (KTD20); "Print report" opens every part first, because a closed part doesn't print, and printing shows only the report.)
  3. Mark a day as changed after closing only when an after-outage entry, void, or correction for that day is recorded after that day's closing time from settings or on a later Manila date (KTD18); normal entries never set the marker. (U11: the marker reads the audit log: a `back_entry`, `void`, or `correct` row for that day whose action time is after the closing time on that day, which also covers every later day. Normal entries write no audit row, and a desk override's `override` row doesn't count, so neither can mark a day. The report lists each late change with who made it, when, and why, so the owner knows which totals moved. The closing time is the setting `reports.closingTime`, 24-hour "HH:MM" in Manila, "21:00" until the owner sets it, exported as `closingTime` from `packages/server/src/reports/reports.service.ts` for U13's closing list (R45) to read too. U11 has no route to change it yet; the owner's screen for it comes with U13's closing list.)
- **Test scenarios:**
  - A day with a ₱100 cash sale, an ₱800 e-wallet renewal, and an ₱80 cash day pass shows cash ₱180, e-wallet ₱800, membership income ₱800, and day-pass income ₱80.
  - A carried-over expiry entry adds nothing to income.
  - A voided payment is left out of every total.
  - A desk override is listed with its staff account and the reason of the rejection it overrode.
  - A record entered after an outage is listed as such.
  - A void recorded the next morning marks the day as changed after closing, and a normal sale recorded after the closing time on the same day does not.
  - A sale at 11:30 PM Manila time counts toward that day, and a sale at 12:30 AM counts toward the next.
  - Reopening an earlier day's report after later renewals and sales shows the same expiring-soon and low-stock lists it showed on the day.
- **Verification:** The owner matches a test day's cash drawer and GCash history against the report without a discrepancy.

### U12. Owner corrections and voids

- **Goal:** The owner fixes mistakes without deleting history, and every dependent number follows the correction.
- **Requirements:** R41, R47, R61; AE11.
- **Dependencies:** U11.
- **Files:** `packages/server/src/corrections/corrections.service.ts`, `packages/server/src/corrections/corrections.routes.ts`, `packages/client/src/owner/CorrectionsPage.tsx`, `packages/server/src/corrections/corrections.service.test.ts` (U12: also `packages/shared/src/corrections.ts` for the void and correction forms, `corrections.routes.test.ts`, and `CorrectionsPage.test.tsx`. The payment correction is `correctPayment` in `payments.service.ts` and the carried-over void is `voidCarriedOverExpiry` in `membership/ledger.ts`, because each record's own service changes it (KTD19). U12 adds no migration: the foundation already has every `voided` column and the `void` and `correct` audit actions.)
- **Approach:**
  1. Give the owner one screen to correct or void sales, payments, check-ins, day passes, and restocks by calling each owning service's operation in one transaction with its audit row (KTD9, KTD19). (U12: the screen is "Corrections" at `/owner/corrections`, in the owner group, and the daily report shows the owner, not staff, a link to it for the day on screen (`?date=`). Every route is owner only, under `/api/corrections`: `GET /?date=` lists the day's records, `POST /<records>/:id/void` with a required reason voids one, for `check-ins`, `payments`, `sales`, `day-passes`, `restocks`, and `carried-over-expiries`, and `PATCH /payments/:id` corrects a payment. The routes call the voids U5, U6, U7, U9, and U10 built and reimplement none of them. A void answers 204, 409 `already_voided` for a repeat, and 404 for a record that doesn't exist. Carried-over dates are on the screen too, because U4c's screen already tells the owner to void a wrong one before entering it again, and the one-per-member rule leaves no other way; `voidCarriedOverExpiry` works like the other voids. The only corrections besides voids are a payment's method and reference number here and U10's stock count correction; any other mistake, like the wrong plan or quantity, is voided and entered again, so every record keeps the values it was saved with. U12 has no audit-history screen, since U12 lists none: the daily report's changed-after-closing list already says who changed what, when, and why. A later audit screen that shows personal values must read both files, as U8 says.)
  2. Void a sale or day pass together with its payment, so the stock, pass validity, and cash totals always move together. (U12: voiding a payment voids what it paid for, through that record's own void: a renewal with `voidRenewal`, a day pass with `voidDayPass`, a sale with `voidSale`. A payment is never voided apart from its record, so voiding a sale's payment and voiding the sale end the same. Renewals are voided through their payment, as AE11 describes, so they have no group of their own.)
  3. Rely on the KTD8 replay and check-in rules, so voided renewals change later expiries and voided scan-using check-ins free the day's scan on their own.
  4. Re-run the U6 reference-number check when a correction changes a payment's method. (U12: `correctPayment` changes only the method and reference, never the amount, and the database's same `payments_reference_number` rule refuses a reference already on file with 409 `reference_on_file`. `correctPaymentSchema` is `paymentSchema` plus the reason, so e-wallet without a reference is refused before saving. Its `correct` audit row holds the method and reference before and after, filed under the payment's own day, so a late correction marks that day too (U11). A correction that changes nothing saves nothing, and a voided payment can't be corrected.)
  5. Group the screen's records by type, with search by date, member, and staff account before a record is selected. (U12: the server sends one day's records, voided ones included and marked, each with the member's name from either file (as the daily report reads them) and the name copied when it was entered. The screen searches that day by member name and by "Entered by" itself. ponytail: one day at a time; a search across days waits until the owner asks for it.)
- **Test scenarios:**
  - Covers AE11. Voiding the September 25 renewal makes the October 28 renewal late and moves the expiry to November 28.
  - Voiding an energy-drink sale voids its payment too, raises its stock by one, and lowers that day's report total.
  - Voiding a sale's payment and voiding the sale end with the same stock count and report totals.
  - After a voided scan-using check-in, the member's next scan that day is accepted, and any override on that day stays listed.
  - After a voided day-pass payment, the pass is rejected as not valid.
  - Correcting a cash payment to e-wallet without a reference number is refused, and with an unused reference it is saved.
  - A staff attempt to void anything is refused.
  - Each correction's audit row holds the before and after values.
- **Verification:** The owner voids a test sale and a test renewal, and the stock count, expiry date, and daily report all reflect it.

### U13. Power outage support

- **Goal:** The desk keeps working through a power cut from a printed list and a paper log, and those records rejoin the system at their original times.
- **Requirements:** R45, R46, R48; F6; AE10, AE12, AE13.
- **Dependencies:** U5, U7, U10.
- **Files:** `packages/server/src/outage/closing-list.service.ts`, `packages/server/src/outage/back-entry.service.ts`, `packages/server/src/outage/outage.routes.ts`, `packages/client/src/print/ClosingList.tsx`, `packages/client/src/desk/BackEntryPage.tsx`, `packages/client/src/owner/ClosingTimeSetting.tsx`, `packages/server/src/outage/closing-list.service.test.ts`, `packages/server/src/outage/back-entry.service.test.ts`
- **Approach:**
  1. Prompt the desk to print the active-member list at the closing time from settings, and make it printable on demand (R45, KTD18). (U13: the closing time is U11's `closingTime` setting (`reports.closingTime`, "HH:MM" Manila time, default "21:00") in `packages/server/src/reports/reports.service.ts`, so one setting serves both the prompt and U11's changed-after-closing marker; U13 defines it with exactly U11's code, so the merge keeps one copy. Staff read it from `GET /api/outage/closing-time`, and only the owner changes it with `PATCH`, on the owner's "Closing time" screen. The prompt sits on the door feed screen, which the desk keeps open, rather than in the shell, so no unit edits `AppShell.tsx`: from the closing time until midnight it says "It's closing time" with a link to the list, and "Not now" hides it until the screen opens again. A browser can't print without its dialog, so it asks rather than prints. The "Member list for a power cut" screen prints a table of every active and expiring-soon member with their expiry date and status word, from `GET /api/outage/closing-list`; expired, never-active, and erased members are left out.)
  2. Build back-entry screens that call each owning service's back-entry operation with an after-outage entry context, so the R48 window and original-time rules apply in one place (KTD19). (U13: one desk screen, "Enter from the paper log" at `/desk/paper-log`, asks what the paper line is: a member's visit or renewal, a walk-in's day pass, or a sale. Each opens the normal desk screen (Check in by name, Renew, Sell day pass, Sell) in its paper log mode, which adds a "Time on the paper log" date-and-time box and sends the record to `/api/outage/check-ins`, `/renewals`, `/day-passes`, or `/sales`, so there is one copy of each form. The time is a Manila wall-clock time like "2026-09-30T17:00" that the server reads with `fromManilaTime` from shared, whatever time zone the phone uses, and the server's own clock is the entry time. The routes call `checkInAtDesk`, `renewMember`, `sellDayPass`, and `recordSale` with an after-outage context, so the services date each record, check the window (staff 24 hours, owner any time), and write their `back_entry` audit rows. A paper visit is judged by the paper's day, so the Check in button stays on for a member expired since. A paper day pass prints no slip, since the walk-in already went in. Restocks have no paper route: R46 names visits, payments, and sales, and `recordRestock` already takes an after-outage context if the owner ever needs one.)
  3. Store a refused back-entry as an audited record listed in the report, so no paper record is lost silently. (U13: `back-entry.service.ts` catches every refusal an owning service answers with, not only the R48 window: a member already checked in that day, an expired member, a reference already on file, a time in the future, and so on. It saves a `back_entry_refused` audit row in its own transaction, since the service's rolled back, with no row id, the error code as the reason, who tried, what was on paper, and the Manila date the record would have had, then answers the screen with the same error. Errors that aren't about the paper record, like the clock guard or a bug, are not stored. U11's report lists these rows, so U13 adds no list of its own.)
  4. Before saving a back-entered renewal that changes a member's expiry, show the expiry before and after, and flag a possible double payment in the report. (U13: `POST /api/outage/renewals/preview` saves nothing and answers the expiry now, the expiry after, worked out by the same replay with the paper renewal added (KTD8), and `paidSince`, true when the member already has a renewal for a later time. The Renew screen shows these with a warning before "Save paper renewal". For the report, `possibleDoublePayments(gym, date)` in `packages/domain/src/reports/double-payments.ts` lists a day's after-outage renewals for a member who paid again in the system, for a later time, before the paper one was typed in. The daily report shows each pair with the member's name under "Entered after an outage", and lists each refused paper record with its reason. It is worked out each time, so voiding either renewal clears the flag. U11 adds it to the report. No migration: the foundation already allows `back_entry_refused` rows with no row id.)
- **Test scenarios:**
  - Covers AE10. A paper check-in from 7:00 AM entered at 9:00 AM shows a 7:00 AM check-in on that Manila date marked as after the outage, and the member's later door scan is rejected as already used today.
  - Covers AE12. A paper renewal from 5:00 PM on September 30, entered at 9:00 AM on October 1, counts as on time and gives October 30.
  - Covers AE13. A staff back-entry of a 30-hour-old sale is refused and listed in the report as refused, and the owner's entry of the same sale is accepted.
  - A back-entered check-in for a member who already has a scan-using check-in that day is refused and listed.
  - A back-entered renewal entered after the member paid again shows the before-and-after expiry and flags a possible double payment.
  - A back-entry with a time in the future is refused.
  - The closing list includes active and expiring-soon members and leaves out expired and erased members.
- **Verification:** In a simulated outage the team prints the list, logs visits and sales on paper, enters them afterward, and the daily report flags each entry.

### U14. Install, device setup, and operations

- **Goal:** Anyone on the team can install the system on a clean gym PC, set up the devices securely, and keep it running through power cuts.
- **Requirements:** R1, R2, R5.
- **Dependencies:** U2.
- **Files:** `ops/INSTALL.md`, `ops/DEVICE-SETUP.md`, `ops/AFTER-POWER-CUT.md`, `ops/OPERATIONS.md`, `ops/install-service.ps1`, `packages/server/src/config.ts`
- **Approach:**
  1. Document installing Node 24, building the app, and registering it as an NSSM service under its own Windows account, restarting on failure and starting on boot (KTD11). (U14: the app goes in `C:\Program Files\Jeyos\app`, where only administrators can change it, and runs as the `JeyosGym` service under a local account `jeyos-svc`. Its random password is never shown or kept; if the service is ever set up again, the account gets a new one. NSSM starts `node` in the server folder with the relative `src\index.ts`, so no argument has a space in it. `INSTALL.md` gives each command by hand instead of `ops/install-service.ps1`, so the team runs and checks each step on the spare PC first; a script can follow once those steps are proven. The app folder must not sit under a folder whose name starts with a dot, because Express refuses to send the client page from such a path. The PC is also set never to sleep, since a sleeping PC cannot answer the door tablet.)
  2. Keep the database, photos, certificates, setup secret, and service credentials in a data folder outside the repo and outside any synced folder, readable only by the service account. (U14: `C:\JeyosData`, locked with `icacls` to Windows itself, administrators, and `jeyos-svc`, with the service's log in `logs\`. The setup secret is 32 random bytes written as hex. The app reads only `JEYOS_DATA_DIR`, and `JEYOS_PORT` stays at its default, 443.)
  3. Set the gym Wi-Fi connection on the gym PC to a Private network and allow only the app's HTTPS port through Windows Firewall, then confirm a phone on the gym Wi-Fi can reach the PC.
  4. Give staff a standard Windows login that cannot read the data folder, and turn on device encryption.
  5. Document the KTD3 certificate steps:
     - Reserve the gym PC's LAN address in the router with the owner's router login. If nobody can sign in to the router, set a fixed address on the gym PC in Windows network settings, picked near the top of the address range and checked unused. Then create the name-constrained authority and the certificate, then move the authority key off the gym PC.
     - Trust it on the gym's devices and the owner's and staff phones (Windows, Android, and iOS, including the separate iOS full-trust step), and never on members' phones.
     - Remove it from a departing staff member's phone.

     (U14: the OpenSSL that comes with Git for Windows makes both certificates, writing straight to the USB drive the owner keeps, so the authority key never touches the gym PC's disk. The authority uses an ECDSA P-256 key, lasts 10 years, and permits only the PC's name, `localhost`, the reserved address, and `127.0.0.1`. The PC's certificate lasts 825 days, the longest iOS accepts for any TLS certificate, and `OPERATIONS.md` renews it every two years. Phones and the tablet open the address, because phones cannot reliably look up a Windows PC's name. The address is written into the authority, so a new address means a new authority and setting up every device again; that is why the address is fixed first.)
  6. Document door tablet setup: scan page pinned with screen pinning or Guided Access, camera permission granted, and screen kept awake. (U14: `DEVICE-SETUP.md` pairs the tablet at `/door` with a code from the owner's Devices screen, as U3c built them. The camera step waits for U22's scan page.)
  7. Document desk printing with headers and footers off, the optional kiosk printing setting, Windows Update active hours covering opening hours, and a UPS recommendation.
  8. Write the after-power-cut check:
     - The service is back and the gym PC still has its reserved address.
     - There is no clock warning.
     - The last records before the cut exist.
     - The tablet reconnects.
     - Paper records get entered (U13).
  9. Document the R5 fallback: when Wi-Fi fails, staff use the app on the gym PC itself through `localhost`. (U14: printing, the Wi-Fi fallback, certificate renewal, staff changes, and restarting the service are in `OPERATIONS.md`. Where `AFTER-POWER-CUT.md` needs a screen that does not exist yet, it names the unit that adds it: the U11 daily report and the U13 back-entry screens. The owner's confirm-the-clock screen is not assigned to a unit yet; `confirmClock` from U2c has no route.)
- **Execution note:** Packaging and configuration; the certificate and tablet steps run during the foundation phase so U22 can prove scanning on real hardware.
- **Test expectation:** none -- operational setup; the clean-install check is the proof.
- **Verification:**
  - On a spare Windows PC, the service starts after a reboot, and the tablet trusts the certificate and scans.
  - The staff login cannot open the data folder, and no certificate authority key remains on the PC.
  - A certificate for an outside domain signed by the gym authority is rejected on the Android and iOS test phones.
  - With the router unplugged, the gym PC still runs check-ins through `localhost`.

### U15. Owner insights

- **Goal:** The owner sees which members are drifting away before they expire and which products will run out soon, computed on the gym PC without internet.
- **Requirements:** R29, R30, R31, R32, R33; AE8.
- **Dependencies:** U5, U11.
- **Files:** `packages/domain/src/insights/renewal-risk.ts`, `packages/domain/src/insights/stock-runout.ts`, `packages/server/src/insights/demo-data.ts`, `packages/server/src/insights/insights.routes.ts`, `packages/client/src/owner/InsightsPage.tsx`, `packages/domain/src/insights/renewal-risk.test.ts`, `packages/domain/src/insights/stock-runout.test.ts`, `packages/server/src/insights/demo-data.test.ts` (U15 also added `packages/domain/src/insights/history.ts` for the visit and stock reads, `packages/server/src/insights/insights.service.ts` for the owner's numbers and member names, `packages/shared/src/insights.ts` for those numbers' form rules, and `packages/client/src/owner/DemoBanner.tsx`, each with its tests.)
- **Approach:**
  1. Implement the KTD12 renewal-risk and days-of-stock-left rules in `packages/domain`, with thresholds read from settings and voided records excluded. (U15: U15 adds no migration. The two rules are pure functions, `renewalRisk` and `stockRunout`, so U17's online service can run them too; `history.ts` beside them reads the records with the existing queries (`ledgersOf`, `salesSection`, `stockOn`) plus two small check-in and stock-movement queries, so a voided visit, renewal, or sale counts nowhere, as on every other screen. The numbers are one owner setting, `insights.rules`, holding the recent days (14), usual weeks (8), drop percent (50), expiry window (30 days), history weeks (4), and restock days (7), so the form saves them together and the schema can check that the history reaches past the recent days. The recent days end today, today included. A member's visits are the days they came in, counted once a day. The usual weeks start no earlier than the member's first visit, so a newer member is compared only with the weeks since they joined. The test is multiplied out in whole numbers, so exactly half is not below half. Only members who are still active and expire within the window are checked; one who stopped before the usual weeks shows no drop, since the rule looks only for a drop. Restock days are the reorder point from the sources: stock at or below the daily sales rate times how long a restock takes, so an item is flagged when it will last 7 days or fewer, or has none left. The run-out day is rounded down, so the owner is never told a day too late. Only the owner may call the routes or open the Insights screen. Each insight says what it noticed, the numbers behind it, and what the owner could do, with each verdict as a heading in words, not a color.)
  2. Return a more-data-needed result until the KTD12 history minimums are met (R32). (U15: a member's 4 weeks count from their first visit that wasn't voided, today included, so one who never came in shows as more data needed by name rather than as steady. A shelf item's 14 days count from its first stock movement, normally its first restock, rather than its first sale, so an item that sits unsold gets "none sold in the last 14 days" instead of waiting forever.)
  3. Point only the insights routes at a separate demo database file filled with generated history, and show a demo banner on every screen while demo mode is on (R33). (U15: demo mode is the setting `JEYOS_INSIGHTS_DEMO=on` when the server starts, and any value but on or off stops it from starting. The demo database is built in memory at each start rather than kept as a file, so its history always ends yesterday and there is nothing to delete at handover. It is filled through the desk's own services in time order, so it can't hold a record the real system would refuse. The owner's numbers still come from the real database. The banner sits in the shell's header on every owner screen; staff screens don't show it, because no staff screen shows demo data.)
- **Test scenarios:**
  - Covers AE8. With one week of recorded check-ins and sales, insights report that more data is needed.
  - A member who averaged 3 visits a week for 8 weeks, visited once in the last 14 days, and expires in 20 days is flagged.
  - A member who averaged 3 visits a week for 8 weeks, visited twice in the last 14 days, and expires in 20 days is flagged, because 1 visit a week is below half of 3.
  - A member with steady visits is not flagged.
  - A product selling 2 a day with 10 in stock shows about 5 days left, and voided sales do not count toward the rate.
  - With demo mode on, insights read the demo database, the banner shows, and a door scan still writes to the real database.
- **Verification:** In demo mode the owner opens insights and sees flagged members and products with the reasons behind each flag.

### U16. Cloud backup

- **Goal:** The gym's data is copied off-site whenever there is internet, it cannot be deleted from the gym PC, and the owner can restore it onto a replacement PC.
- **Requirements:** R34, R43, R62.
- **Dependencies:** U20.
- **Files:** `ops/litestream.yml`, `ops/BACKUP-RESTORE.md`, `packages/server/src/backup/heartbeat.ts`, `packages/server/src/backup/status.ts`, `packages/server/src/backup/photo-sync.ts`, `packages/client/src/owner/BackupStatus.tsx`, `packages/server/src/backup/heartbeat.test.ts`, `packages/server/src/backup/status.test.ts`, `packages/server/src/backup/photo-sync.test.ts` (U16: no `BackupStatus.tsx`; the backup shows on the System Status screen the owner already checks. Also `object-store.ts` for the bucket, `restore.ts` and `restore-command.ts` for finishing a restore, `ops/run-litestream.ps1`, and the gym migration `0005_backup_state`.)
- **Approach:**
  1. Run Litestream as a second NSSM service replicating to the replica prefix with the KTD13 key and retention rules, reading its keys from environment variables loaded from the data folder. (U16: the storage provider is still the team's choice, so everything speaks plain S3. The keys live in `backup.env` in the locked data folder, not in the NSSM settings, which any Windows user can read. The server loads that file itself when it starts; Litestream can't, so the `JeyosBackup` service runs `ops/run-litestream.ps1`, which reads the file and then starts Litestream. Without the file the gym runs as before and System Status says "Not set up". Litestream 0.5 keeps 14 days of daily snapshots, copies only `gym.db`, and serves its counters on `127.0.0.1:9090` only. The replica folder is `replica/<name>`, such as `replica/gym-2026-12-08`. "Starting fresh replication" after a restore, a rollback, or a failed upgrade means `litestream reset` and a new name, so a database that went back in time never mixes with the newer copy. The old folder is deleted by hand 14 days later, since it holds erased members' old values (R62). The restore key lives in `restore-key.env` on the owner's USB drive, and `.gitignore` now blocks every `*.env` file.)
  2. Write the heartbeat row every five minutes, and read the last successful replication from Litestream's metrics for the status screen. (U16: the `backup_state` table holds one row with the heartbeat and the last upload time; `latestHeartbeat(db)` is the read U17 uses. The row appears with the first heartbeat, which runs only when `backup.env` is set up, since U17 publishes with the same keys. Litestream's counters have no "last upload" time, so every five minutes the server reads its PUT count less its failed PUTs and saves the time whenever that number changed, including a drop to a number above 0 after Litestream restarts. The first reading after the server starts only sets the starting count. The saved time can be up to five minutes late. The heartbeat itself changes the file every five minutes, so a working backup uploads all night and never looks stale. System Status warns after 24 hours without an upload, and while a set-up backup has never uploaded.)
  3. Upload new and changed photos on a schedule, only for members who consented to the online backup (R8), and delete an erased member's photos as current objects when U8 queues them, leaving their old versions to expire after 14 days. (U4b keeps those members' photos in `photos/online-backup/` and the others in `photos/local-only/`, so the upload reads only the first folder.) (U8: nothing is queued. The upload mirrors `photos/online-backup/` and deletes each bucket photo whose file is gone. That covers erased members, replaced photos, and members who withdrew the backup, whose photos U8 moves to `photos/local-only/`.) (U16: the photos sit under `replica/photos/`, so only the gym PC key and the restore key reach them. A photo is never changed in place, because a replaced one gets a new file name, so comparing names is enough. The upload runs with the heartbeat every five minutes; a failure is logged and tried again next time. The bucket is reached through a small `ObjectStore` with `put`, `get`, `list`, and `delete`, as a folder for tests or as an S3 bucket through signed requests made with Node's own `crypto` and `fetch`, so no new dependency. The signing itself is in `packages/shared/src/s3.ts`, so the hosted service (U17) reads the publish prefix with the same code, and U17's publish job uses the same store. The signing is tested against AWS's published examples; the real bucket is checked by hand.)
  4. Write the restore procedure for a replacement PC using the owner-held restore key, including starting fresh replication after a restore or rollback. (U16: `ops/BACKUP-RESTORE.md`. After Litestream restores `gym.db`, `npm run backup:finish-restore --workspace @jeyos/server -- <restore-key.env>` downloads the photos and gives each member who declined the backup a placeholder name, "Re-enter name", in the new local-only file. Without it the app couldn't open those members at all. Staff then type the phone and email and the owner types the name, as for any edit (R59). Their codes and visits come back with the database. The bucket checks in the test scenarios below need the real bucket, so they are Part 2 of the runbook, which the team runs; the Windows proof from the Risks table is its last section, "Prove it on Windows first".)
- **Execution note:** Prove it with a real restore onto a second machine, not just a successful upload.
- **Test scenarios:**
  - An anonymous request for a bucket object is refused.
  - The gym PC's key cannot delete an object version or change bucket settings, and an object it deletes stays restorable for 14 days.
  - The hosted service's key cannot read the replica prefix or write anything.
  - With the gym PC online but idle overnight, the backup status is not shown as stale.
  - With no successful replication for 24 hours, the owner screen warns that the backup is stale.
  - After an erasure, the member's photos are gone from the bucket.
  - A member who declined the online backup has no photo in the bucket, and the replica holds no name or contact details for them.
  - After a restore onto a replacement PC, a member who declined the online backup comes back without name, contact details, or photo, and staff re-enter them at the desk.
- **Verification:** A restore onto another laptop, using the owner-held restore key, reproduces the members, payments, and a matching daily report.

### U17. Owner view from home

- **Goal:** The owner checks today's business from any phone with internet, even while the gym PC is off, without exposing anything the views do not need.
- **Requirements:** R35, R36, R43; AE9.
- **Dependencies:** U11. The publish job uploads with the KTD13 bucket credentials, so this unit does not wait on Litestream replication (U16).
- **Files:** `packages/online/src/server.ts`, `packages/online/src/restore-latest.ts`, `packages/server/src/backup/publish.ts`, `packages/online/src/owner-views.ts`, `packages/online/src/auth.ts`, `packages/online/src/online-db.ts`, `packages/online/src/restore-latest.test.ts`, `packages/server/src/backup/publish.test.ts`, `packages/online/src/owner-views.test.ts`, `packages/online/src/auth.test.ts` (U17: also `packages/domain/src/published/published-copy.ts` for the copy's tables, `packages/online/src/html.ts` for the escaping page builder, `config.ts` and `index.ts` to start the service, `test-copy.ts` for the tests' copies, `server.test.ts`, and `ops/ONLINE-SETUP.md`.)
- **Approach:**
  1. Add the gym PC publish job, which runs the `packages/domain` expiry replay and report aggregation and uploads the filtered published database to the publish prefix (KTD13). (U17: the server publishes when it starts and every five minutes, once `JEYOS_PUBLISH_FOLDER` is set; without it nothing is published. Each copy is built from scratch in memory and read in one transaction of the gym database, never the local-only file, so a declined member's name can't reach it by mistake. A member is published with name, phone, and email only when their newest consent answer is yes. Erased members have no ledger, so they are left out. The storage provider isn't chosen, so uploads go through a one-method `ObjectStore`; the only implementation is a folder standing in for the bucket, for tests and trying it out. The bucket version is a TODO in `publish.ts` and `restore-latest.ts`: no dependency-free S3 signing was written, because the online package may not import the server's code and the same signing code would have to live in both. The copy's heartbeat is the moment the job read the gym database. U16's heartbeat row, for the Litestream replica, is separate: the copy doesn't read it, so the two units don't depend on each other. U17 adds no gym or local-only migration.) (U16, merged after U17: the bucket TODO is done. The S3 signing lives in `packages/shared/src/s3.ts` with no Node or browser globals: each caller passes in its own SHA-256 and HMAC from Node's `crypto` and sends the request with `fetch`, so the gym PC and the host share one copy of it. The publish job now uses U16's `ObjectStore` in `packages/server/src/backup/object-store.ts`; U17's own folder store in `publish.ts` is gone. With `backup.env` in the data folder, the copy goes to the bucket's `publish/` folder; without it, `JEYOS_PUBLISH_FOLDER` still works for trying it out. Publishing runs in U16's five-minute step, right after the heartbeat, so there is one timer and the copy's heartbeat is the same time as the heartbeat row. The host reads the bucket with the same five `JEYOS_BUCKET_*` settings, holding its own read-only key, and needs `JEYOS_PUBLISH_FOLDER` only when they are missing.)
  2. Define the published database's own schema and version, owned by this unit, and have the hosted service download the latest file into a private staging file, check its integrity, signature, and schema version, then swap it in atomically. (U17: the tables are plain SQL in `packages/domain/src/published/published-copy.ts`, and the version, 1, is the file's `PRAGMA user_version`. A table change raises it. The service accepts only its own version: a newer or an older copy is refused and the previous copy keeps serving with a notice, so the gym PC and the host must run the same release. The gym PC signs with Ed25519 from Node's crypto. It makes `publish-signing-key.pem` in the data folder the first time and writes the public key as one line to `publish-public-key.txt`, which the team copies into the host's secret setting `JEYOS_PUBLISH_PUBLIC_KEY`. The signature and the database travel as one object, the 64-byte signature first, so a new file can't arrive with an old signature. The service checks the signature before writing anything, then writes the staging file only its own account can read, runs `integrity_check`, reads the version, and swaps by closing the old copy, renaming over it, and opening the new one read-only, with nothing in between that a request could see. After a restart it serves the last good copy at once. A signature alone would let someone who can write the publish prefix put back an older copy the gym PC once signed, undoing a password change, so the service also takes only a copy whose heartbeat is strictly newer than the newest it ever accepted. That heartbeat is kept in the service's own database, so a restart can't roll back either. The same copy again is no news and shows no notice; an older one keeps the current copy with a notice. A gym PC clock set back pauses publishing until it passes the last heartbeat, which the clock guard (KTD7) already makes the owner fix.)
  3. Serve today's sales, attendance, stock, and expiring members from the values stored in the published database, stamped with its newest heartbeat time (R35, R36). (U17: one server-rendered page at `/`, with no script at all. The copy holds the day's totals, sales by product, the stock with its warnings, and the expiring-soon list, as the gym PC worked them out, so the service adds no business rule. "last updated 4:10 PM" adds the date when the copy is from another day. A member who declined the online backup shows as "Member no. 8 (details kept at the gym only)". Every value goes through the `html` template tag in `html.ts`, which escapes it; there is no way to put unescaped text in a page.)
  4. Sign the owner in with the owner password hash from the published copy, with rate limiting, an idle timeout, and security headers, read the host's keys from its secret settings, and offer no write routes. (U17: only the owner's account is published, so a staff name gets "Wrong sign-in name or password". The password is always checked against the owner's hash, whatever name was typed, so the timing can't reveal the name. Five wrong tries per sign-in name in 15 minutes and the session rows live in the service's own database, written again in `auth.ts` because the online package may not import the server's. The idle timeout is the owner's setting from the gym PC, carried in the copy. Each session stores the SHA-256 of the owner's password hash it started with, so a copy with a new hash ends it on the next request. The cookie is `__Host-`, `HttpOnly`, `Secure`, and `SameSite=Strict`, and sign-out needs the page's CSRF token. The content security policy allows no script and only the page's one style, by its hash. `server.test.ts` lists every route, and the only POSTs are signing in and out; the copy is opened read-only.)
  5. Keep online-only records in the service's own database, which swaps never touch. (U17: `online.db` in `JEYOS_ONLINE_DATA_DIR`, separate from the copy, with the gym PC's connection settings. It keeps its version in `PRAGMA user_version` with a list of steps in `online-db.ts`, which are only ever added, and the service refuses a file a newer release made. U19 adds the send log as the next step.)
- **Test scenarios:**
  - Covers AE9. With the newest heartbeat at 4:10 PM, the view shows "last updated 4:10 PM" and omits a 6:00 PM renewal until a newer copy arrives.
  - The published database has no staff, session, device, one-time code, recovery, audit, or payment detail tables, and each member's expiry in it matches the gym PC's replay.
  - A member who declined the online backup appears in the published file without name, contact details, photo, or password hash.
  - A published file with a newer schema version than the service expects is not swapped in, and the previous copy keeps serving with a stale notice.
  - The owner signs in with the gym password, and a staff account is refused.
  - The sixth wrong online password within 15 minutes is rate-limited.
  - A published file that changes the owner's password hash ends the owner's online sessions.
  - Every attempt to change data is refused because no write route exists.
  - Swapping in a new published file leaves the online-only database unchanged.
- **Verification:** With the gym PC switched off, the owner opens the view from a phone on mobile data.

### U18. Member logins

- **Goal:** Members see their own code, expiry, and visits through the online service, from home or inside the gym while its internet is up, and nobody else's.
- **Requirements:** R37, R43.
- **Dependencies:** U17.
- **Files:** `packages/server/src/members/member-login.ts`, `packages/client/src/desk/MemberAccessCode.tsx`, `packages/client/src/desk/SetMemberPassword.tsx`, `packages/online/src/member-views.ts`, `packages/server/src/members/member-login.test.ts`, `packages/online/src/member-views.test.ts` (U18: also `packages/domain/src/schema/member-logins.ts` for the gym PC's login table, `packages/shared/src/member-login.ts` for the two forms, the gym migration `0006_member_logins`, `secondsToWait` in the gym PC's `rate-limit.ts`, the member sign-in in `packages/online/src/auth.ts`, and `uqr` added to the online package for the QR picture.)
- **Approach:**
  1. Let staff issue a one-time code at the desk under the KTD5 code rules, and let the member set a password with it on a gym device at the desk (R37). (U18: the code is a `member_access` row in `one_time_codes`, which gained a `member_id` column, with one code per member and a 30-minute expiry. Staff press **Give an online login code** on the member's page (`POST /api/member-login/codes`), and the member types the code and a password on the desk screen at `/desk/members/:id/online-password`. A member who said no to the online backup gets no code (409 `no_online_backup`), and the page says why. The code is checked with its quick SHA-256 lookup and used up before the slow password hash runs, so wrong codes cost the gym PC nothing. Wrong codes count five per member and ten per device address in 15 minutes, and a right one isn't counted. There is no gym-wide count: anyone could fill it and lock every member out, and the 20-letter code, about 97 bits, is the real defence. A right code clears only the member's count, so it can't give a guessing device fresh tries.)
  2. Store the password hash on the gym PC, so it reaches the published online copy with the next publish (KTD13). (U18: in a new `member_logins` table, one row per member, which erasure deletes along with any desk code. Each copy publishes the login only while the member's newest answer keeps the online backup, so a member who withdraws loses their online login with the next copy and gets it back if they say yes again. The published copy's version is now 2, with new `member_logins`, `visits`, and `coaching_sessions` tables, and only members with a published login have their visits and coaching sessions in it.)
  3. Have the publish job wrap each member's door code with a key derived from that member's password, using a different derivation from the sign-in verifier, and re-wrap it at the next publish after any desk password reset (KTD13). (U18: when the member sets the password, the gym PC works out a 64-byte key with scrypt and a fresh random salt, which is another method and salt than the argon2id or bcrypt sign-in hash. It keeps that key in `member_logins`, never the password: the gym PC already holds the door code itself, so the key gives nothing away there, and the key is never published, only the salt. Every publish locks the member's current code with AES-256-GCM under the key's first half, with the member's number checked along with it, so a replaced card's new code reaches the member too. The nonce comes from the code and the key's second half, so the same code locks the same way at every publish and the copy changes only when the code or the password does. The settings live once, as `DOOR_CODE_WRAP` in the domain's `published-copy.ts`, and each side does its own crypto with Node's built-in `crypto`.)
  4. Unwrap the code in the hosted service only while handling that member's sign-in, hold it in their server-side session for that session alone, and never write it to the service's own database or logs. (U18: the code is kept in a map in the service's memory, keyed by the session's token hash. The session row in `online.db` holds only the member's number, through the service's second database step, which adds `member_id` to `sessions`, so U19's send log is now the third step. A restart forgets the codes, so members sign in again. A member's session ends when the newest copy has another password hash or another locked code, so they sign in again to see a new card's code.)
  5. Give members no session on the gym PC: its only member route sets a password with a desk code, and members' phones never install the gym certificate authority (KTD3). (U18: `POST /api/member-login/password` is declared for anyone, like the tablet's pairing, since the desk code is the proof. It sets no cookie, and a member's number or name signs in to nothing on the gym PC.)
  6. Limit a signed-in member on the hosted service to their own code, expiry, visits, and coaching sessions bought, and add member requests to the KTD6 permission matrix on both servers (R43). (U18: members sign in at `/member/sign-in` with their member number. Five wrong tries per member number in 15 minutes, counted on the number itself, so 8, 08, and 008 share one count, and anything else shares one fixed count. The page at `/member` reads the member only from the session, never from the address. The owner's view sends a member to their own page, and the member page sends the owner to the member sign-in. The code shows as text and as a QR picture drawn in the page through the escaping `html` tag, since the page's security policy loads no image. The gym PC's matrix has a member requester, who gets in only where anyone does, and the hosted service's test checks the owner, a member, and a signed-out browser on every page.)
  7. Handle a forgotten password with a new desk code. (U18: the same button gives a new code, which replaces any earlier one, and the new password replaces the old login. The next copy locks the code with the new key, and the old password stops working online.)
- **Test scenarios:**
  - A one-time code sets a password once, and reusing it or using an expired code is refused.
  - A signed-in member cannot fetch another member's code, expiry, or visits online.
  - Member requests to any gym PC route other than setting a password with a desk code are refused.
  - A password set at the desk works on the hosted service after the next publish.
  - The published file's stored door code cannot be read without the member's password, and the stored password hash does not unwrap it.
  - After a desk password reset, the next publish re-wraps the code and the old password no longer unwraps it.
- **Verification:** A test member sets a password at the desk, then signs in from a phone on mobile data and from a phone on the gym Wi-Fi while the internet is up, sees only their own details, and sees no certificate warning.

### U19. Expiry reminders

- **Goal:** Members get one timely reminder before and at expiry, and never a false one.
- **Requirements:** R38, R8.
- **Dependencies:** U17.
- **Files:** `packages/online/src/reminders/schedule.ts`, `packages/online/src/reminders/send.ts`, `packages/online/src/reminders/providers.ts`, `packages/online/src/reminders/schedule.test.ts` (U19: also `send.test.ts` and `providers.test.ts` next to them, the `reminders` column in the domain's `published-copy.ts` and the gym PC's `publish.ts`, the send log in `online-db.ts`, the swap hook in `restore-latest.ts`, the settings in `config.ts` and `index.ts`, and `ops/ONLINE-SETUP.md`.)
- **Approach:**
  1. Run a scheduled job on the hosted service that finds members due a reminder from the expiry dates stored in the published database. (U19: the job runs when the service starts and then every hour, or every `JEYOS_REMINDER_EVERY_MINUTES`. The copy had each member's email but not their answer to reminders, so the gym PC now publishes a `reminders` column, 1 only when the member's newest answers say yes to both the online backup and reminders, and the copy's version goes from 2 to 3. A member gets two reminders for each last active day: "before", from `JEYOS_REMINDER_DAYS_BEFORE` days ahead, 3 unless set, until the last day itself, and "expired", from the day after it. The expired one goes out only in its first week, so the day reminders go live doesn't email every member who left long ago. A renewal moves the date in the copy, so the old date's reminders never come due and the new date gets its own. The email names the gym and the date and nothing else, like "Your Jeyo's Hardhit Fitness Center membership's last day is Dec 10, 2026. Renew at the front desk to keep training.")
  2. Send only when the newest heartbeat is on or after the day the reminder comes due (R38). (U19: every rule is judged on the Manila day of the copy's `heartbeat_at`, never today's date, so a reminder that came due while the gym PC was off waits for its next copy. If that copy is already past the last day, only the expired reminder goes out. The rules are a pure function in `schedule.ts`, tested without a database or clock.)
  3. Record each send in the online-only database so no reminder repeats, and purge erased members from that database when U8 queues it. (U8: nothing is queued. Each published copy leaves erased members out, so at each swap the service deletes the send-log rows of members missing from the new copy.) (U19: the send log is `reminder_sends`, the online database's third step, one row per member, kind, and last active day. A row is written before the email goes out, so a second run, even one started meanwhile, skips it, and it is deleted again if the provider refuses, so the next run retries. A crash between the two loses that one reminder rather than sending it twice. The job reads the whole copy before its first send and stops if a newer copy is swapped in meanwhile, since that copy may show a renewal or an erasure. `restoreLatest` calls `forgetErasedMembers` right after each swap. Failures log the member's number, never the address.)
  4. Use email by default and SMS through Semaphore if the owner chooses it, which remains an open question. (U19: no provider is chosen and no account was made. Reminders go through a one-method `ReminderSender` in `providers.ts`: an email sender that posts JSON `{ from, to, subject, text }` with a Bearer key to `JEYOS_EMAIL_API_URL` using Node's own `fetch`, so no new package, and a folder sender, set with `JEYOS_REMINDER_FOLDER`, that writes each email as a text file for trying it out. With neither set, the service logs that reminders are off and sends none. SMS is not built: until the owner chooses it, a member with a phone number but no email gets no reminder, though the consent text mentions a text. `ops/ONLINE-SETUP.md` lists what the team must choose: email or SMS, the email provider, and the days before.)
- **Test scenarios:**
  - A due reminder with an up-to-date copy is sent once, and a second run sends nothing.
  - A due reminder whose newest heartbeat is before its due day waits for a newer copy.
  - A member whose renewal appears in the copy gets no expiry reminder.
  - An erased member gets no reminder and has no rows left in the online-only database.
- **Verification:** A test member receives the reminder email for an expiry set a few days ahead.

### U20. Releases, migrations, and system status

- **Goal:** The team ships updates to the live gym PC without losing or corrupting data, and anyone can check the system's health on one screen.
- **Requirements:** R39, R56.
- **Dependencies:** U2, U3.
- **Files:** `packages/server/src/release/schema-version.ts`, `packages/server/src/release/pre-update-copy.ts`, `packages/server/src/release/upgrade.ts`, `packages/server/src/release/system-status.ts`, `packages/client/src/owner/SystemStatusPage.tsx`, `ops/UPDATE-AND-ROLLBACK.md`, `packages/server/src/release/schema-version.test.ts`, `packages/server/src/release/upgrade.test.ts`, `packages/server/src/release/system-status.test.ts` (U20: also `snapshot.ts` for the before and after snapshots, `this-release.ts` for the version and the intended-changes list, `release-command.ts` for the commands, and `test-migrations.ts`, which stands in for the previous and next releases in the tests. The routes and the copy code share one file each, as `auth/devices.ts` does.)
- **Approach:**
  1. Store the schema version, and refuse to start when the database is newer than the code (KTD17). (U20: the version is how many migrations a file has had, read from Drizzle's own `__drizzle_migrations` table, so U20 adds no migration. Migrations are only ever added after go-live, so the count says which release made a file. Each file has its own. The server now also refuses a file an older release made, instead of migrating it on start: only the upgrade command migrates, after the copy, so a release can't change the tables without a way back. A brand-new file is still set up from scratch. On a team member's own PC, an old test data folder must be upgraded the same way or deleted.)
  2. Build the pre-update copy with SQLite's backup API plus the photo folder into a dated folder inside the service-account data folder, and delete each copy 14 days after its release is confirmed (KTD17). (U20: `npm run release:before --workspace @jeyos/server`, run from the running release's folder with the services stopped, copies `gym.db` and `local-only.db` with the backup API and the `photos` folder into `update-copies/<UTC time>` in the data folder, and writes `copy.json` with the before snapshot. It refuses a database at another schema version, so the before snapshot always comes from the code that made it. `release:confirm` stamps every unconfirmed copy, a rolled-back release's too, so none stays forever. The server deletes copies confirmed 14 or more days ago when it starts and every hour, since the gym PC runs for weeks.)
  3. Build the upgrade command that runs the release diagram's sequence: the previous release records the before snapshot, the new release records the after snapshot, and only differences missing from the release's intended-changes list restore the copy. (U20: `release:upgrade`, run from the new release's folder, applies both files' migrations, runs `PRAGMA foreign_key_check` and `integrity_check`, and takes the after snapshot for the same Manila day as the before one, so an update past midnight compares the same 90 days. A snapshot is a flat list of named values: `expiry.<member id>` and `report.<date>.<takings, income, or checkInCounts>.<total>` from U11's `dailyReport`. A value only the new release has, like a new report total, isn't compared; a value that disappears counts as changed. The intended-changes list is in `packages/server/src/release/this-release.ts`, with the release's version, and each entry must name the value with its exact before and after. Any failure puts the copy back by itself, deleting the files' `-wal` and `-shm` logs first, and the command exits with an error. `release:restore` puts the newest copy back for a rollback after the upgrade passed.)
  4. Install releases into side-by-side folders, so rollback points the service back at the previous one. (U20: each release is cloned at its tag into `C:Program FilesJeyos<version>`, and NSSM's `AppDirectory` points the service at one; the first install's `C:Program FilesJeyosapp` counts as the first release folder. `ops/UPDATE-AND-ROLLBACK.md` has the steps and the rollback drill, which forces the mismatch by selling a day pass between the copy and the upgrade.)
  5. Build the owner's System Status screen with the fields listed in Operational Notes, including a warning when the data folder sits inside a synced folder. (U20: "System status" at `/owner/system-status`, from `GET /api/system-status`, owner only, since it shows where the data lives. The clock check is read-only from `system_state`; the owner fixes the clock on the separate Clock screen. The certificate expiry is read from the TLS file with Node's `X509Certificate`, with a warning in the month before it and when the file can't be read. The synced-folder warning matches a folder named OneDrive, Dropbox, Google Drive, or iCloud Drive anywhere in the path, so a sync folder renamed to something else isn't caught. Replication shows "Not set up" until U16. Member totals come from U7's `listMembers`, so they match the Members screen. `createApp` now also takes `dataDir`, `certFile`, and `updateCopiesDir`.)
  6. Before the first migration release, confirm how the pinned Drizzle version rebuilds SQLite tables. (U20: drizzle-kit 0.31 rebuilds a table SQLite can't alter as `PRAGMA foreign_keys=OFF`, a new `__new_<table>`, a copy of the rows, `DROP TABLE`, a rename, and `PRAGMA foreign_keys=ON`. drizzle-orm 0.45 runs every new migration inside one `BEGIN`/`COMMIT`, where SQLite ignores `foreign_keys`, so the checks stay on: rebuilding a table other rows point at fails, and the whole upgrade rolls back. `DROP TABLE` also deletes the table's hand-written triggers, the clock guard and the audit triggers, and the rebuild never writes them again, as U7a and U10a found. A migration that rebuilds a table must add its triggers again by hand. `migrations.test.ts` now fails when any trigger a migration wrote is missing after all of them run, and `clock-guard.test.ts` already fails when a table with `entered_at` has no clock guard.)
- **Execution note:** Start with the upgrade test against a database built by the previous release, before the first release that carries a migration.
- **Test scenarios:**
  - A database built by the previous release's migrations upgrades, and every member's expiry and the last 90 days of report totals match.
  - A migration that fails midway leaves the database exactly as it was.
  - An older release refuses to start on a newer schema version.
  - A pre-update copy taken with the services stopped restores to identical report totals.
  - A release whose intended-changes list names a corrected expiry passes, and the same change missing from the list restores the copy.
  - A pre-update copy is removed once 14 days have passed since its release was confirmed.
  - The status screen warns when the data folder is inside a OneDrive folder and shows the certificate expiry date.
- **Verification:** In a rollback drill on a copy, a release with a migration is applied, a mismatch is forced, and the previous release returns with baseline totals.

### U21. Go-live, member import, and handover

- **Goal:** Jeyo's switches from logbooks to the system with every current member's expiry carried over correctly, and the owner can run it alone after the semester.
- **Requirements:** R44, R50, R8.
- **Dependencies:** U7, U14, U20.
- **Files:** `ops/GO-LIVE.md`, `ops/OWNER-GUIDE.md`, `ops/HANDOVER.md`, `packages/domain/src/membership/import-summary.ts`, `packages/client/src/owner/ImportReconciliation.tsx`, `packages/domain/src/membership/import-summary.test.ts` (U21: also `members.service.ts` and `members.routes.ts` for the server side, `CarryOverExpiry.tsx` and `MemberProfile.tsx` for the double read, and their tests. `OWNER-GUIDE.md` walks the owner through each menu screen by its menu label and points to every runbook; there is no Clock screen in this stack yet, so the guide says to fix the clock as System Status's warning says.)
- **Approach:**
  1. Count the paper baseline before install: logbook and wall-list members split into still active and already expired on go-live day. (U21: Part 2 of `ops/GO-LIVE.md`. A member whose last active day is go-live day itself counts as still active (R55).)
  2. The owner enters each carried-over expiry while a second person reads from the paper, and a reconciliation screen compares entered counts by status with the baseline. (U21: the double read is enforced, not just a habit. The carried-over date form asks for the date twice, the second time as the second person reads it aloud, and shows "The two dates differ" and saves nothing until both match. The check is only on the screen, since the server gets one date either way. The same form is now on the member page for the owner, because a date voided on Corrections had no screen to type the right one. The "Import check" screen at `/owner/import-check` reads `GET /api/members/import-reconciliation?date=`, owner only. It splits each member's non-voided carried-over date into still active and already expired on the go-live day chosen, counting by the carried-over date, not today's expiry, so a member who renewed since still counts as the paper did. The owner types the paper totals in, and the screen shows each difference. The paper totals are not saved, so there is no migration: the printed, signed page is the record. It also picks 10 random entries for the line-by-line check and lists every entry for finding a missing one.)
  3. Keep the paper logbook for two weeks alongside the system, comparing daily check-in counts. (U21: Part 6 of `ops/GO-LIVE.md` compares the daily report's "All visits" with the logbook each night; no code.)
  4. Record consent for carried-over members according to the owner's answer to the open consent question. (U21: still the owner's call. `ops/GO-LIVE.md` Part 1 has a blank for the answer and suggests signed paper slips collected before go-live, typing in only members who signed, since the register form already requires the gym-PC consent.)
  5. Run the handover checklist: (U21: `ops/HANDOVER.md`, signed by the owner. Demo mode, from U15, is turned off by setting `JEYOS_INSIGHTS_DEMO=off` in the service's environment with NSSM and restarting, then checking Insights shows no demo banner; its sample history is only in memory, so there is nothing to delete. The bucket, host, and SMS lines apply once U16, U17, and U19 exist.)
     - The owner performs each runbook drill alone.
     - Outside accounts move into the owner's name, and student accounts are disabled with bucket keys rotated.
     - One copy of the certificate authority key exists, handed to the owner, and every team copy is destroyed and confirmed in writing.
     - Demo mode is turned off, the demo data removed, and test members erased.
     - The certificate renewal date and a support contact are recorded.
- **Test scenarios:**
  - The reconciliation screen's counts by status match the entered carried-over entries.
  - The import day's daily report shows ₱0 membership income.
- **Verification:**
  - The owner signs the import reconciliation, with totals matching the paper baseline and 10 random entries matching exactly.
  - The owner signs the handover sheet.

### U22. Door scan page and end-to-end scan test

- **Goal:** The door tablet reads member cards and day passes with its camera over the gym network and shows each result clearly.
- **Requirements:** R13, R14; F1; AE7.
- **Dependencies:** U5, U14.
- **Files:** `packages/client/src/door/ScanPage.tsx`, `packages/client/src/door/scanner.ts`, `packages/client/src/door/scanner.test.ts`, `packages/client/src/door/ScanPage.test.tsx`, `e2e/door-scan.spec.ts`, `e2e/fixtures/member-qr.y4m` (U22: became `e2e/fake-camera.ts`, which writes the video when the tests start)
- **Approach:**
  1. Build the KTD4 scanner: rear camera, 5 to 10 detection attempts per second, the bundled polyfill when the detector is missing or cannot read QR codes, and typed input accepted. (U22: the camera looks about 7 times a second, one look at a time so a slow tablet never piles them up. The polyfill is `barcode-detector` 3.2.5; the client also names `zxing-wasm` 3.1.8, the reader it uses, only so the build copies the reader's `.wasm` file into its own files, and a test fails if the two versions ever differ. The polyfill would fetch that file from a CDN on the internet, so it is told to load the bundled copy from the gym PC, and it loads it as soon as the screen opens, so a reader that can't start says so instead of the camera silently reading nothing. Starting the reader needs `'wasm-unsafe-eval'` in the content security policy: it allows compiling WebAssembly the page loaded from the gym PC itself, and still no `eval()` of text and no script from elsewhere. The client is one page for every screen, so every screen's policy has it, not only `/door`. A keyboard-style scanner types into the whole page and presses Enter; there is no text box, so no touch keyboard pops up over the camera. When the camera is blocked or missing, the screen says so in words the owner can act on and the scanner still works. A scan answered "not paired" sends the tablet back to the pairing form with "This tablet is no longer paired". The door uses its own words for each refusal, written for the person at the door, such as "Please see the front desk".)
  2. Ignore the same code read again within 3 seconds, so one card held up submits one scan. (U22: the 3 seconds count from the last time the code was seen, so a card held up for 10 seconds still sends one scan; the code must be out of sight for 3 seconds to send again. Typed scans go through the same check.)
  3. Show the name, the photo when one exists, the result, and the reason from the U5 scan response (R14).
  4. Clear the result from the screen after 5 seconds, so the next person in line does not see the previous member's name and photo. (U22: each new result, or message that a scan couldn't be sent, starts its own 5 seconds.)
- **Execution note:** Prove scanning on the real door tablet over the gym network before the parallel tracks start.
- **Test scenarios:**
  - Covers AE7. A result for a member without a photo shows the name and result only.
  - The polyfill loads when `BarcodeDetector` is missing or does not support QR codes, and it never requests a file from outside the gym PC.
  - Typed input from a keyboard-style scanner submits the same way as a camera read.
  - The same code read repeatedly within 3 seconds submits one scan.
  - A result, including the member's photo, clears from the door screen 5 seconds after it appears.
  - End to end, the fake camera plays a member QR video, the door page shows the acceptance, and the desk page shows the event. (U22: the Playwright run has only the built client and no gym PC server, so Playwright answers the door's two `/api` requests itself, and the desk half is not covered yet; it needs an end-to-end setup that starts the real server. The fake video is made from code with `uqr` when the tests start, so no picture file is committed. The tests use full Chromium in headless mode, because the smaller headless-only build has no camera, even a fake one. One test reads the card through the fake camera, sees one scan sent while the card stays in view, sees the result clear after 5 seconds, and checks that every file, the reader's `.wasm` included, came from the page's own server; on Windows Chromium has no built-in detector, so this runs the polyfill. The other blocks the camera and checks that typed input from a scanner still checks people in.)
- **Verification:** On the gym network, the real tablet scans a printed card with no certificate warning, the desk screen updates within about two seconds, and a second scan is rejected, including once with the router's internet connection unplugged.

### U23. Receipt photos on e-wallet payments

- **Goal:** Staff can attach a photo of the customer's GCash or Maya receipt to any e-wallet payment, and the owner can open it during the end-of-day check.
- **Requirements:** R64.
- **Dependencies:** U6, U11.
- **Files:** `packages/server/src/payments/receipts.ts`, `packages/server/src/payments/payments.routes.ts`, `packages/client/src/desk/ReceiptPhoto.tsx`, `packages/client/src/owner/ReceiptRetentionSetting.tsx`, `packages/server/src/payments/receipts.test.ts`, `packages/client/src/desk/ReceiptPhoto.test.tsx`
- **Approach:**
  1. Add one migration with a receipt file name column on payments, and register the retention setting in days, 30 at first (KTD18).
  2. Accept a receipt for a non-voided e-wallet payment through the KTD21 pipeline, reusing U4b's photo code rather than copying it, and refuse one for a cash payment. Replacing a receipt keeps an audit row with both file names.
  3. Serve the receipt through an owner and staff route, and link it from the Renew, Sell day pass, and Sales screens after saving, and from the daily report's e-wallet list (R28). As with member photos, the payment is saved first and the photo added after, so a refused photo never undoes a sale.
  4. Delete receipts older than the retention setting when the server starts and every hour after, and log how many. (U23: changed from once a day with an audit row for each. An audit row must name the account that acted, and here nobody did; a `correct` row would also mark every month-old report as changed after closing (R61). Age counts from when the payment was entered, so a receipt on an old paper-log payment is kept its full time. Each run also deletes receipt files no payment points at, such as one a power cut left behind. The job is `deleteExpiredReceipts` in `receipts.ts`, not a file of its own. Pre-update copies (U20) hold their own copy of the photos until 14 days after their release is confirmed. The owner changes the number of days, from 1 to 365, on the Receipt photos screen, which warns that a smaller number deletes photos for good.)
- **Test scenarios:**
  - A GCash payment accepts a JPEG receipt, and the stored file has no GPS metadata.
  - A receipt for a cash payment is refused, and so is a renamed executable.
  - A door device or signed-out request for a receipt is refused.
  - With retention at 30 days, a 31-day-old receipt is deleted and a 29-day-old one stays, and the payment itself is unchanged.
  - The receipts folder is not in the list of files U16 uploads.
- **Verification:** A staff member records a GCash renewal, photographs the receipt, and the owner opens it from that day's report.

### U24. Self-service day passes and desk approvals

- **Goal:** A walk-in paying by GCash or Maya requests a day pass on the door tablet, and staff approve it from a pending list that chimes on the desk.
- **Requirements:** R19, R42, R65, R66; F8; AE17, AE18, AE19.
- **Dependencies:** U9, U22, U23.
- **Files:** `packages/server/src/approvals/approvals.service.ts`, `packages/server/src/approvals/approvals.routes.ts`, `packages/server/src/events/desk-feed.ts`, `packages/shared/src/approvals.ts`, `packages/client/src/door/BuyDayPass.tsx`, `packages/client/src/door/DoorScreen.tsx`, `packages/client/src/desk/waiting-requests.ts`, `packages/client/src/desk/Approvals.tsx`, `packages/client/src/desk/chime.ts`, `packages/server/src/approvals/approvals.routes.test.ts`, `packages/client/src/door/DoorScreen.test.tsx`, `packages/client/src/desk/Approvals.test.tsx`, `packages/client/src/desk/chime.test.ts`, `e2e/door-day-pass.spec.ts`
- **Approach:**
  1. Add one migration with the `approval_requests` table from KTD21, holding the kind, status, method, reference number, receipt file name, requesting device, deciding staff account, and the time columns. (U24: it also holds the rejection reason, the name of the account that decided, and the day pass an approval made, so the tablet can fetch the right QR code.)
  2. Add door routes, declared `allow("door")` and rate-limited per tablet: one creates a request with method, reference, and receipt photo, refusing a reference already on file or already waiting (AE19); one lets the tablet read only its own request's status and, once approved, its pass QR. (U24: a third door route gives the day-pass price, and each tablet may send 20 requests in 15 minutes.) Update the permission matrix so the door still reaches nothing else (R42).
  3. Add owner and staff routes to list waiting requests, open a request's receipt, approve, and reject with a reason. Approving changes the status and runs `sellDayPass` with the U23 receipt in one transaction (KTD21); a request already decided or expired is refused.
  4. Expire waiting requests after 15 minutes, checked whenever requests are read and once a minute (AE18).
  5. Send new and decided requests over the desk feed, add the "Approvals" desk screen and the waiting count in the menu, and play the chime with the Web Audio API. (U24: the feed sends the whole waiting list when a desk connects and after every change, so a desk that reconnects needs no catching up.)
  6. Add "Buy a day pass" to the door scan page: show the price, take the method and reference, photograph the receipt, then wait for the answer and show the pass, a rejection reason, or "Please see the front desk". Return to scanning after the pass has been shown for 60 seconds, so the next person never sees it. (U24: the tablet goes back to scanning while a request waits, so members can still get in. `DoorScreen.tsx` switches between scanning, buying, and the answer.)
- **Test scenarios:**
  - Covers AE17. An approved request creates one payment under the approving staff account with its receipt, the tablet gets the pass, and the pass's first scan is accepted.
  - Covers AE18. A request unanswered for 15 minutes expires, and approving it afterward is refused.
  - Covers AE19. A request with a reference number already on file is refused at the tablet.
  - Two desks approving the same request at the same moment give one payment and one pass.
  - A rejected request creates no payment and shows the reason on the tablet.
  - A tablet cannot read another tablet's request or any receipt, and a staff request to the door routes is refused.
  - The desk feed delivers a new request to a signed-in desk within about two seconds, and a desk that reconnects receives requests it missed.
- **Verification:** On the gym network, a teammate requests a pass on the real tablet with a test GCash transfer and a receipt photo, the desk chimes, staff approve it, and the tablet shows a pass that scans in.

---

## Verification Contract

The root scripts come from U1, and the CI check runs on every pull request the team opens.

| Gate | How to run | When | What it proves |
|---|---|---|---|
| Type check | `npm run typecheck` | Every pull request, in CI | All five packages compile |
| Lint and format | `npm run lint` | Every pull request, in CI | Shared code style holds and no raw HTML rendering exists |
| Secret scan | Part of the CI check | Every pull request | No bucket, host, or messaging key is committed |
| Unit and integration tests | `npm test` | Every pull request, in CI | Business rules, services, routes, security checks, and the permission matrix |
| Schema drift and upgrade test | Part of `npm test` in CI | Pull requests that change the schema or migrations | Migrations match the schema and upgrade the previous release's database without changing expiries or report totals |
| End-to-end browser test | `npm run test:e2e` | Every pull request, in CI | The built client loads in Chromium, and from U22 on, the scan path works end to end with a simulated camera |
| Test coverage | `npm run test:coverage` | Every pull request, in CI | Coverage stays at or above 80 percent |
| Dependency audit | Part of the CI check | Every pull request | No dependency carries a known moderate or higher vulnerability |
| Real-device scan | Scan a printed card on the door tablet over the gym Wi-Fi, once with the internet disconnected | After U22 and before each client demo | Camera, certificate, and offline scanning work on the actual hardware |
| Clean install | Follow `ops/INSTALL.md` on a spare Windows PC and reboot | After U14 and before go-live | The service, certificates, account restrictions, and restart behavior work from scratch |
| Update rehearsal | Run the new release against a copy of the gym database in a second data folder on the gym PC | Before each release that carries a migration | The upgrade leaves yesterday's report totals and every expiry unchanged |
| Rollback drill | Follow `ops/UPDATE-AND-ROLLBACK.md` with a forced mismatch | Once before the first migration release | The previous release and data come back |
| Power-cut drill | Unplug the gym PC during a test sale, then follow `ops/AFTER-POWER-CUT.md` | After U13 and U14 | Saved records survive, the clock guard works, and paper entries rejoin |
| Import reconciliation | Follow `ops/GO-LIVE.md` | At go-live | Carried-over members match the paper baseline |
| Restore drill | Follow `ops/BACKUP-RESTORE.md` onto a second machine with the read-only key | After U16 | The off-site copy is actually restorable |
| Owner handover drill | The owner performs each runbook drill alone | Before the end of the semester | The owner can run the system without the team |

---

## Definition of Done

**Whole project**

- Every core requirement (R1 through R28, R41, R42, R44, and R45 through R63) is traced to a merged unit whose tests pass.
- The CI check passes on the main branch.
- The permission matrix test covers every discovered API route, including the live feed and photo routes.
- The real door tablet has scanned printed cards over the gym Wi-Fi with local HTTPS.
- `ops/INSTALL.md` reproduces a working system on a clean Windows PC, and no certificate authority key remains on the gym PC.
- The rollback drill and the power-cut drill have passed.
- Each release to the gym PC has a filled update checklist from `ops/UPDATE-AND-ROLLBACK.md`.
- The import reconciliation and the owner handover sheet are signed, outside accounts are in the owner's name, and student access is removed.
- No database file, member photo, certificate, backup, credential, or other personal data is committed to the repo.
- Code left over from abandoned or experimental attempts is removed from the codebase.
- Each extra built meets its unit's verification, and any extra cut for time is recorded as cut.

**Each unit**

- Its test scenarios exist and pass, and its verification outcome has been observed.
- A teammate reviewed and approved its pull request before merge.
