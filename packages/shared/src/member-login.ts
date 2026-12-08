// The member login forms at the desk (R37, KTD5, U18), shared so the desk screens and the gym PC
// agree: staff ask for a member's one-time code, and the member types it with a new password.
import { z } from "zod";

import { passwordSchema } from "./password.ts";

const memberId = z.number().int().positive();

export const memberAccessCodeSchema = z.object({ memberId });

export const setMemberPasswordSchema = z.object({
  memberId,
  // The code from the desk screen. Dashes, spaces, and lower case don't matter
  code: z.string().trim().min(1, "Enter the code from the desk").max(100),
  password: passwordSchema,
});
