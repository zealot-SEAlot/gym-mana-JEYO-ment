// Who is signed in, for a screen that shows the owner more than staff, like the member page's name
// box and erase button (R4, R59, R62). AppShell provides it around every screen. Hiding a button is
// not access control: the server's allow(...) on each /api route is (KTD6).
import { createContext, use } from "react";

import type { SignedIn } from "./LoginPage.tsx";

export const SignedInContext = createContext<SignedIn | null>(null);

/** The signed-in account, or null outside the shell (screen tests that don't provide it). */
export function useSignedIn(): SignedIn | null {
  return use(SignedInContext);
}
