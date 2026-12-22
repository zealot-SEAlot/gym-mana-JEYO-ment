CREATE TABLE `approval_requests` (
	`id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`method` text NOT NULL,
	`reference_number` text NOT NULL,
	`reference_number_key` text GENERATED ALWAYS AS (lower(replace(reference_number, ' ', ''))) VIRTUAL,
	`receipt_file_name` text,
	`device_id` integer,
	`requested_at` text NOT NULL,
	`decided_by_account_id` integer,
	`decided_by_name` text,
	`decided_at` text,
	`rejection_reason` text,
	`day_pass_id` integer,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`decided_by_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`day_pass_id`) REFERENCES `day_passes`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "approval_requests_kind" CHECK(kind IN ('day_pass')),
	CONSTRAINT "approval_requests_method" CHECK(method IN ('gcash', 'maya')),
	CONSTRAINT "approval_requests_reference" CHECK(replace(reference_number, ' ', '') <> ''),
	CONSTRAINT "approval_requests_receipt_while_waiting" CHECK(status <> 'waiting' OR receipt_file_name IS NOT NULL),
	CONSTRAINT "approval_requests_answer_matches_status" CHECK((status IN ('waiting', 'expired') AND decided_by_account_id IS NULL AND decided_by_name IS NULL AND decided_at IS NULL AND rejection_reason IS NULL AND day_pass_id IS NULL) OR (status = 'approved' AND decided_by_account_id IS NOT NULL AND decided_by_name IS NOT NULL AND decided_at IS NOT NULL AND rejection_reason IS NULL AND day_pass_id IS NOT NULL) OR (status = 'rejected' AND decided_by_account_id IS NOT NULL AND decided_by_name IS NOT NULL AND decided_at IS NOT NULL AND rejection_reason IS NOT NULL AND trim(rejection_reason) <> '' AND day_pass_id IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `approval_requests_day_pass_id_unique` ON `approval_requests` (`day_pass_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `approval_requests_waiting_reference` ON `approval_requests` (`reference_number_key`) WHERE status = 'waiting';