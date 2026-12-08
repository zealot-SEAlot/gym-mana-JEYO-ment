CREATE TABLE `member_logins` (
	`member_id` integer PRIMARY KEY NOT NULL,
	`password_hash` text NOT NULL,
	`password_hash_method` text NOT NULL,
	`wrap_salt` text NOT NULL,
	`wrap_key` text NOT NULL,
	`set_at` text NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "member_logins_password_hash_method" CHECK(password_hash_method IN ('argon2id', 'bcrypt'))
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_one_time_codes` (
	`id` integer PRIMARY KEY NOT NULL,
	`purpose` text NOT NULL,
	`code_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`member_id` integer,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "one_time_codes_purpose" CHECK(purpose IN ('recovery', 'pairing', 'member_access')),
	CONSTRAINT "one_time_codes_member_access" CHECK((purpose = 'member_access') = (member_id IS NOT NULL)),
	CONSTRAINT "one_time_codes_code_hash" CHECK(length(code_hash) = 64)
);
--> statement-breakpoint
INSERT INTO `__new_one_time_codes`("id", "purpose", "code_hash", "created_at", "expires_at") SELECT "id", "purpose", "code_hash", "created_at", "expires_at" FROM `one_time_codes`;--> statement-breakpoint
DROP TABLE `one_time_codes`;--> statement-breakpoint
ALTER TABLE `__new_one_time_codes` RENAME TO `one_time_codes`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `one_time_codes_code_hash_unique` ON `one_time_codes` (`code_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_time_codes_one_recovery` ON `one_time_codes` (`purpose`) WHERE purpose = 'recovery';--> statement-breakpoint
CREATE UNIQUE INDEX `one_time_codes_one_pairing` ON `one_time_codes` (`purpose`) WHERE purpose = 'pairing';--> statement-breakpoint
CREATE UNIQUE INDEX `one_time_codes_one_per_member` ON `one_time_codes` (`member_id`) WHERE purpose = 'member_access';