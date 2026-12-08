CREATE TABLE `backup_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`heartbeat_at` text NOT NULL,
	`replicated_at` text,
	CONSTRAINT "backup_state_one_row" CHECK(id = 1)
);
