import { describe, expect, it } from "vitest";

import { checkInRefusal, dayPassRefusal, memberCodeFrom, shortenedScan } from "./rules.ts";

// A member whose carried-over expiry is October 30, on a day they are active
const ACTIVE = { expiresOn: "2026-10-30", usedToday: false };
const TODAY = "2026-09-15";

describe("check-in rules", () => {
  it("AE1: after a 6:00 AM check-in, a 6:00 PM scan is refused as already used today, and the desk may override it", () => {
    const after6am = { ...ACTIVE, usedToday: true };

    expect(checkInRefusal(after6am, TODAY, "scan_using")).toBe("already_used_today");
    expect(checkInRefusal(after6am, TODAY, "override")).toBeNull();
  });

  it("AE15: of a door and a desk check-in at the same moment, the one saved second sees the scan used and is refused", () => {
    // The first one saved finds the day's scan free
    expect(checkInRefusal(ACTIVE, TODAY, "scan_using")).toBeNull();
    // Saving it used the scan, so the second one, door or desk, finds it used
    expect(checkInRefusal({ ...ACTIVE, usedToday: true }, TODAY, "scan_using")).toBe(
      "already_used_today",
    );
  });

  it("accepts an active member's first check-in of the day", () => {
    expect(checkInRefusal(ACTIVE, TODAY, "scan_using")).toBeNull();
  });

  it("refuses an expired member before asking whether the scan is used, at the door and the desk (R16, R17)", () => {
    const expired = { expiresOn: "2026-09-14", usedToday: true };

    expect(checkInRefusal(expired, TODAY, "scan_using")).toBe("expired");
    expect(checkInRefusal(expired, TODAY, "override")).toBe("expired");
  });

  it("counts the expiry day itself as active (R55), and a member never made active as expired", () => {
    expect(checkInRefusal({ ...ACTIVE, expiresOn: TODAY }, TODAY, "scan_using")).toBeNull();
    expect(checkInRefusal({ ...ACTIVE, expiresOn: null }, TODAY, "scan_using")).toBe("expired");
  });

  describe("day passes", () => {
    // A pass bought on September 15, not yet used at the door
    const BOUGHT_15TH = { validOn: "2026-09-15", voided: false, usedAtDoor: false };

    it("AE5: refuses a pass on its second door scan that day, and on September 16", () => {
      expect(dayPassRefusal(BOUGHT_15TH, "2026-09-15", "scan_using")).toBeNull();
      expect(dayPassRefusal({ ...BOUGHT_15TH, usedAtDoor: true }, "2026-09-15", "scan_using")).toBe(
        "pass_not_valid",
      );
      expect(dayPassRefusal(BOUGHT_15TH, "2026-09-16", "scan_using")).toBe("pass_not_valid");
    });

    it("lets the desk re-admit the holder later that same day, but not the next day (R20)", () => {
      const used = { ...BOUGHT_15TH, usedAtDoor: true };

      expect(dayPassRefusal(used, "2026-09-15", "override")).toBeNull();
      expect(dayPassRefusal(used, "2026-09-16", "override")).toBe("pass_not_valid");
    });

    it("refuses a voided pass at the door and the desk (R47)", () => {
      const voided = { ...BOUGHT_15TH, voided: true };

      expect(dayPassRefusal(voided, "2026-09-15", "scan_using")).toBe("pass_not_valid");
      expect(dayPassRefusal(voided, "2026-09-15", "override")).toBe("pass_not_valid");
    });
  });

  describe("scanned values", () => {
    it("reads a member code, ignoring spaces around it and letter case from a keyboard-style scanner", () => {
      const code = "9F3A0C4E9F3A0C4E9F3A0C4E9F3A0C4E";

      expect(memberCodeFrom(code)).toBe(code);
      expect(memberCodeFrom(` ${code.toLowerCase()}\n`)).toBe(code);
    });

    it.each([
      ["too short", "9F3A0C4E"],
      ["too long", "9F3A0C4E9F3A0C4E9F3A0C4E9F3A0C4E00"],
      ["not hex", "ZZZZ0C4E9F3A0C4E9F3A0C4E9F3A0C4E"],
      ["a web address", "https://example.com/9F3A0C4E9F3A"],
    ])("treats a value that is %s as no member code", (_label, scanned) => {
      expect(memberCodeFrom(scanned)).toBeNull();
    });

    it("keeps only the first 12 characters of a scan, too few to be a working code (KTD10)", () => {
      expect(shortenedScan("9F3A0C4E9F3A0C4E9F3A0C4E9F3A0C4E")).toBe("9F3A0C4E9F3A");
      expect(shortenedScan("  abc  ")).toBe("abc");
    });

    it("keeps HTML as plain characters, for screens to show as text", () => {
      expect(shortenedScan("<img src=x onerror=alert(1)>")).toBe("<img src=x o");
    });

    it.each([
      ["empty", "   "],
      ["holding a control character", "abc\u0000def"],
      ["outside plain ASCII", "café"],
    ])("stores nothing for a scan that is %s", (_label, scanned) => {
      expect(shortenedScan(scanned)).toBeNull();
    });
  });
});
