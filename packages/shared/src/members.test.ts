import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  carryOverExpirySchema,
  consentChangeSchema,
  CONSENT_TEXT,
  editMemberSchema,
  eraseMemberSchema,
  registerMemberSchema,
} from "./members.ts";

// A filled-in form that passes; each test changes one thing
const form = {
  name: "Ana Cruz",
  phone: "0917 123 4567",
  email: "",
  consentTextVersion: CONSENT_TEXT.version,
  storeOnGymPc: true,
  onlineBackup: true,
  reminders: true,
};

// The messages validate.ts sends back, by field
function errorsFor(changes: Record<string, unknown>) {
  const result = registerMemberSchema.safeParse({ ...form, ...changes });
  return result.success ? {} : z.flattenError(result.error).fieldErrors;
}

describe("registerMemberSchema", () => {
  it.each([
    ["0917 123 4567"],
    ["0917-123-4567"],
    ["09171234567"],
    ["+63 917 123 4567"],
    ["639171234567"],
  ])("stores the mobile number %s as 09171234567", (phone) => {
    expect(registerMemberSchema.parse({ ...form, phone }).phone).toBe("09171234567");
  });

  it.each([["0917 123 456"], ["0817 123 4567"], ["(032) 123 4567"], [""]])(
    "refuses %j as a mobile number",
    (phone) => {
      expect(errorsFor({ phone })).toEqual({
        phone: ["Enter a mobile number like 0917 123 4567"],
      });
    },
  );

  it("stores a blank email as none, and a typed one in lower case", () => {
    expect(registerMemberSchema.parse(form).email).toBeNull();
    expect(registerMemberSchema.parse({ ...form, email: " Ana@Example.com " }).email).toBe(
      "ana@example.com",
    );
    expect(errorsFor({ email: "ana@" })).toEqual({
      email: ["Enter an email like ana@example.com, or leave it blank"],
    });
  });

  // The desk screen checks the form with this schema and sends what it returns; the server then
  // checks that again. So the schema must accept its own output, blank email (null) included
  it.each([[""], [" Ana@Example.com "]])("accepts its own output for the email %j", (email) => {
    const checked = registerMemberSchema.parse({ ...form, email });
    expect(registerMemberSchema.parse(checked)).toEqual(checked);
  });

  it("refuses a member who doesn't agree to storing data on the gym PC", () => {
    expect(errorsFor({ storeOnGymPc: false })).toEqual({
      storeOnGymPc: ["The member must agree to this to register"],
    });
  });

  it("accepts a member who declines the online backup and reminders", () => {
    expect(errorsFor({ onlineBackup: false, reminders: false })).toEqual({});
  });

  it("refuses reminders without the online backup", () => {
    expect(errorsFor({ onlineBackup: false, reminders: true })).toEqual({
      reminders: ["Reminders need the online backup"],
    });
  });

  it("refuses a form that showed an older consent text", () => {
    expect(errorsFor({ consentTextVersion: "2020-01-01" })).toEqual({
      consentTextVersion: ["Reload the page to see the current consent text"],
    });
  });
});

describe("carryOverExpirySchema", () => {
  it.each([["2026-10-30"], ["2028-02-29"], ["2020-01-01"]])("accepts %s", (expiresOn) => {
    expect(carryOverExpirySchema.parse({ expiresOn })).toEqual({ expiresOn });
  });

  it.each([["2026-02-30"], ["2027-02-29"], ["30/10/2026"], ["2026-10-30T00:00:00Z"], [""]])(
    "refuses %j",
    (expiresOn) => {
      expect(
        z.flattenError(carryOverExpirySchema.safeParse({ expiresOn }).error!).fieldErrors,
      ).toEqual({ expiresOn: ["Enter a date like 2026-10-30"] });
    },
  );
});

describe("editMemberSchema", () => {
  it("cleans each field it gets the same way as registration, and leaves out the rest", () => {
    expect(editMemberSchema.parse({ phone: "+63 917 123 4567", email: "" })).toEqual({
      phone: "09171234567",
      email: null,
    });
    expect(editMemberSchema.parse({})).toEqual({});
  });

  it("refuses an empty name", () => {
    expect(z.flattenError(editMemberSchema.safeParse({ name: " " }).error!).fieldErrors).toEqual({
      name: ["Enter the member's name"],
    });
  });
});

describe("consentChangeSchema", () => {
  const answers = { consentTextVersion: CONSENT_TEXT.version, onlineBackup: false };

  it("accepts withdrawing the online backup, and refuses reminders without it", () => {
    expect(consentChangeSchema.safeParse({ ...answers, reminders: false }).success).toBe(true);
    expect(
      z.flattenError(consentChangeSchema.safeParse({ ...answers, reminders: true }).error!)
        .fieldErrors,
    ).toEqual({ reminders: ["Reminders need the online backup"] });
  });
});

describe("eraseMemberSchema", () => {
  it("needs a reason", () => {
    expect(eraseMemberSchema.parse({ reason: " asked in writing " })).toEqual({
      reason: "asked in writing",
    });
    expect(eraseMemberSchema.safeParse({ reason: "" }).success).toBe(false);
  });
});
