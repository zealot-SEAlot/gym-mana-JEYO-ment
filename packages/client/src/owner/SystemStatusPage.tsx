// The owner's System Status screen (U20, Operational Notes): the one place to check after an
// install, an update, or a power cut. Read only; the warnings say where to fix each problem.
import { MEMBERSHIP_STATUSES, STATUS_WORDS } from "@jeyos/shared";
import type { MembershipStatus } from "@jeyos/shared";
import { useCallback, useEffect, useState } from "react";

import { api } from "../api.ts";
import { errorMessage } from "../forms.tsx";

// The answer to GET /api/system-status. Times are UTC text, like every time the server stores
interface SystemStatus {
  appVersion: string;
  schemaVersion: { gym: number; localOnly: number };
  clock: {
    now: string;
    latestEnteredAt: string | null;
    behind: boolean;
    confirmedAt: string | null;
  };
  certificateExpiresAt: string | null;
  dataFolder: { path: string; syncedFolder: string | null };
  lastUpdateCopy: {
    takenAt: string;
    release: string;
    upgraded: boolean;
    confirmedAt: string | null;
  } | null;
  // The cloud backup (U16): setUp is false until the bucket settings are given to the gym PC
  backup: { setUp: boolean; replicatedAt: string | null; stale: boolean };
  members: Record<MembershipStatus, number>;
}

// Renew the certificate in the month before it stops working (ops/OPERATIONS.md)
const RENEW_WITHIN_MS = 31 * 24 * 60 * 60 * 1000;

// Times are stored in UTC and shown in gym time, whatever time zone this device is set to (KTD7)
const gymTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "medium",
  timeStyle: "short",
});
const gymDate = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium" });

function shown(utc: string): string {
  return gymTime.format(new Date(utc));
}

function warningsFor(status: SystemStatus): string[] {
  const warnings: string[] = [];
  if (status.dataFolder.syncedFolder !== null) {
    warnings.push(
      `The data folder is inside ${status.dataFolder.syncedFolder}. Sync programs can break the database while the app writes to it. Move the data folder out, as the install guide says.`,
    );
  }
  if (status.clock.behind) {
    warnings.push(
      "The PC's clock reads earlier than the latest saved record, so new records are refused. Fix the clock on the Clock screen.",
    );
  }
  if (status.certificateExpiresAt === null) {
    warnings.push("The certificate file can't be read. Phones will show a security warning.");
  } else if (
    Date.parse(status.certificateExpiresAt) - Date.parse(status.clock.now) <
    RENEW_WITHIN_MS
  ) {
    warnings.push(
      `The certificate stops working on ${gymDate.format(new Date(status.certificateExpiresAt))}. Renew it now.`,
    );
  }
  const { backup } = status;
  if (backup.stale && backup.replicatedAt !== null) {
    warnings.push(
      `The cloud backup has not uploaded since ${shown(backup.replicatedAt)}, over a day ago. Check the internet and the backup service, as ops/BACKUP-RESTORE.md says.`,
    );
  } else if (backup.setUp && backup.replicatedAt === null) {
    warnings.push(
      "The cloud backup has not uploaded anything yet. If this stays for more than ten minutes, check the backup service, as ops/BACKUP-RESTORE.md says.",
    );
  }
  return warnings;
}

export function SystemStatusPage() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await api<SystemStatus>("/system-status", { userStarted: true }));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = status?.lastUpdateCopy ?? null;
  return (
    <>
      <h1>System status</h1>
      {error !== null && <p role="alert">{error}</p>}
      {status === null ? (
        error === null && <p>Loading the status…</p>
      ) : (
        <>
          {warningsFor(status).map((warning) => (
            <p key={warning} role="alert">
              {warning}
            </p>
          ))}
          <dl>
            <dt>App version</dt>
            <dd>{status.appVersion}</dd>
            <dt>Schema version</dt>
            <dd>
              Gym database {status.schemaVersion.gym}, local-only file{" "}
              {status.schemaVersion.localOnly}
            </dd>
            <dt>Clock check</dt>
            <dd>
              The PC reads {shown(status.clock.now)}.{" "}
              {status.clock.behind ? "That is behind the latest saved record." : "That is fine."}{" "}
              {status.clock.confirmedAt === null
                ? "The owner has not confirmed the clock yet."
                : `Last confirmed ${shown(status.clock.confirmedAt)}.`}
            </dd>
            <dt>Certificate expires</dt>
            <dd>
              {status.certificateExpiresAt === null
                ? "Can't read the certificate"
                : gymDate.format(new Date(status.certificateExpiresAt))}
            </dd>
            <dt>Data folder</dt>
            <dd>{status.dataFolder.path}</dd>
            <dt>Last update copy</dt>
            <dd>
              {copy === null
                ? "None yet"
                : `${shown(copy.takenAt)}, taken by release ${copy.release}. ${
                    copy.confirmedAt === null
                      ? copy.upgraded
                        ? "The update passed and waits to be confirmed."
                        : "The update has not passed."
                      : `Confirmed ${shown(copy.confirmedAt)}; deleted 14 days later.`
                  }`}
            </dd>
            <dt>Last cloud backup</dt>
            <dd>
              {!status.backup.setUp
                ? "Not set up"
                : status.backup.replicatedAt === null
                  ? "No upload yet"
                  : shown(status.backup.replicatedAt)}
            </dd>
            <dt>Members</dt>
            <dd>
              {MEMBERSHIP_STATUSES.map(
                (memberStatus) => `${STATUS_WORDS[memberStatus]} ${status.members[memberStatus]}`,
              ).join(", ")}
            </dd>
          </dl>
        </>
      )}
      <button
        type="button"
        onClick={() => {
          void load();
        }}
      >
        Refresh
      </button>
    </>
  );
}
