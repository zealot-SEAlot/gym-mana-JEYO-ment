import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emailApiSender, folderSender } from "./providers.ts";

const EMAIL = { to: "ana@example.test", subject: "Your membership", text: "Renew soon." };

describe("folderSender (U19: trying reminders out without sending anything)", () => {
  it("writes each email as a text file in the folder", async () => {
    const parent = mkdtempSync(join(tmpdir(), "jeyos-outbox-"));
    const folder = join(parent, "outbox");

    await folderSender(folder).send(EMAIL);
    await folderSender(folder).send(EMAIL);

    const files = readdirSync(folder);
    expect(files).toHaveLength(2);
    expect(readFileSync(join(folder, files[0]!), "utf8")).toBe(
      "To: ana@example.test\nSubject: Your membership\n\nRenew soon.\n",
    );
    rmSync(parent, { recursive: true, force: true });
  });
});

describe("emailApiSender (U19: an email provider's web API)", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const sender = emailApiSender({
    url: "https://email.example.test/send",
    key: "not-a-real-key",
    from: "Jeyo's Hardhit <reminders@example.test>",
  });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the email as JSON with the key as a Bearer token", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}"));

    await sender.send(EMAIL);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://email.example.test/send");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ authorization: "Bearer not-a-real-key" });
    expect(JSON.parse(init?.body as string)).toEqual({
      from: "Jeyo's Hardhit <reminders@example.test>",
      ...EMAIL,
    });
  });

  it("fails with the status only when the provider refuses", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad address ana@example.test", { status: 422 }));

    await expect(sender.send(EMAIL)).rejects.toThrow(
      /^The email provider refused a reminder: 422$/,
    );
  });
});
