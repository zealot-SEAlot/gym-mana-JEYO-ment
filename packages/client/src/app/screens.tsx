// Every screen behind sign-in, and which menu group it sits in (KTD14, KTD20). Later units add their
// screens to SCREENS: "desk" screens are for the owner and staff, "owner" screens for the owner only
// (R4). The menu and the routes are both built from this one list, so a screen can't be in the menu
// without a route, or the other way round.
// Leaving a screen out of a role's menu is not access control: the server's allow(...) on each /api
// route is (KTD6).
import type { AccountRole } from "@jeyos/shared";
import type { ReactNode } from "react";

import { CheckInByName } from "../desk/CheckInByName.tsx";
import { DoorFeed } from "../desk/DoorFeed.tsx";
import { ExpiringSoon } from "../desk/ExpiringSoon.tsx";
import { MemberList } from "../desk/MemberList.tsx";
import { RegisterMemberPage } from "../desk/RegisterMemberPage.tsx";
import { RenewPage } from "../desk/RenewPage.tsx";
import { SalePage } from "../desk/SalePage.tsx";
import { SellDayPass } from "../desk/SellDayPass.tsx";
import { DevicesPage } from "../owner/DevicesPage.tsx";
import { PlansPage } from "../owner/PlansPage.tsx";
import { ProductsPage } from "../owner/ProductsPage.tsx";
import { RestockPage } from "../owner/RestockPage.tsx";
import { StaffPage } from "../owner/StaffPage.tsx";

export type ScreenGroup = "desk" | "owner";

export interface Screen {
  // The address, such as "/owner/staff"
  path: string;
  // The menu text
  label: string;
  group: ScreenGroup;
  element: ReactNode;
}

// In menu order
export const GROUP_LABELS: Record<ScreenGroup, string> = {
  desk: "Front desk",
  owner: "Owner",
};

// Staff see the front desk screens; the owner sees those and the owner screens
const GROUPS_FOR: Record<AccountRole, readonly ScreenGroup[]> = {
  staff: ["desk"],
  owner: ["desk", "owner"],
};

/** The screens this role's menu and routes include. */
export function screensFor(role: AccountRole, screens: readonly Screen[]): Screen[] {
  return screens.filter((screen) => GROUPS_FOR[role].includes(screen.group));
}

export const SCREENS: readonly Screen[] = [
  // Every door scan, live, with "Check in anyway" for a second visit (R14, R16, KTD10)
  { path: "/desk/door-feed", label: "Door feed", group: "desk", element: <DoorFeed /> },
  { path: "/desk/check-in", label: "Check in by name", group: "desk", element: <CheckInByName /> },
  // A walk-in pays and gets a one-day pass to scan at the door (R19, R20)
  {
    path: "/desk/day-pass",
    label: "Sell day pass",
    group: "desk",
    element: <SellDayPass />,
  },
  {
    path: "/desk/register",
    label: "Register member",
    group: "desk",
    element: <RegisterMemberPage />,
  },
  // Every member with a status color and word (R10), and the expiring-soon list (R12)
  { path: "/desk/members", label: "Members", group: "desk", element: <MemberList /> },
  {
    path: "/desk/expiring-soon",
    label: "Expiring soon",
    group: "desk",
    element: <ExpiringSoon />,
  },
  // Opened from a member's Renew link, as /desk/renew?member=12 (F3)
  { path: "/desk/renew", label: "Renew", group: "desk", element: <RenewPage /> },
  // Plans and the day-pass price are the owner's alone (R4, R6)
  { path: "/owner/plans", label: "Plans and prices", group: "owner", element: <PlansPage /> },
  { path: "/owner/staff", label: "Staff", group: "owner", element: <StaffPage /> },
  // Members from the logbook, with their expiry carried over (R44). Owner only: staff can't make a
  // member active without a payment (R4)
  {
    path: "/owner/existing-member",
    label: "Add existing member",
    group: "owner",
    element: <RegisterMemberPage existingMember />,
  },
  { path: "/owner/devices", label: "Devices", group: "owner", element: <DevicesPage /> },
  // Ringing up sealed items, shakes, and coaching (R22 to R25, F4)
  { path: "/desk/sell", label: "Sell", group: "desk", element: <SalePage /> },
  // Prices, restocks, and stock corrections are the owner's alone (R4, R26, R63)
  { path: "/owner/products", label: "Products", group: "owner", element: <ProductsPage /> },
  { path: "/owner/stock", label: "Stock", group: "owner", element: <RestockPage /> },
];
