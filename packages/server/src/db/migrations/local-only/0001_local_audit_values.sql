CREATE TABLE `audit_personal_values` (
	`id` integer PRIMARY KEY NOT NULL,
	`audit_log_id` integer NOT NULL,
	`member_id` integer NOT NULL,
	`field` text NOT NULL,
	`before` text,
	`after` text,
	`redacted` integer DEFAULT false NOT NULL,
	CONSTRAINT "audit_personal_values_redacted_blank" CHECK(redacted = 0 OR (before IS NULL AND after IS NULL))
);
--> statement-breakpoint
-- U8: the two triggers below are written by hand, like the gym's 0001_triggers, because Drizzle's
-- table definitions can't describe them. They make this table as append-only as the gym's
-- (KTD9): no row is deleted, and the only change allowed is an erasure's redaction, inside a
-- transaction the server flagged on this connection (erasure_in_progress, db/client.ts)
CREATE TRIGGER audit_personal_values_no_delete BEFORE DELETE ON audit_personal_values
BEGIN
  SELECT RAISE(ABORT, 'audit_personal_values rows cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER audit_personal_values_only_redact BEFORE UPDATE ON audit_personal_values
WHEN NOT (
  erasure_in_progress() = 1
  AND NEW.redacted = 1
  AND NEW.before IS NULL
  AND NEW.after IS NULL
  AND NEW.id = OLD.id
  AND NEW.audit_log_id = OLD.audit_log_id
  AND NEW.member_id = OLD.member_id
  AND NEW.field = OLD.field
)
BEGIN
  SELECT RAISE(ABORT, 'audit_personal_values rows can only be redacted by an erasure');
END;
