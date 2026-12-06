CREATE TABLE `team_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ref` text NOT NULL,
	`to_who` text NOT NULL,
	`text` text NOT NULL,
	`status` text DEFAULT 'sending' NOT NULL,
	`session_url` text,
	`error` text,
	`reply` text,
	`reply_link` text,
	`replied_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `team_messages_ref_idx` ON `team_messages` (`ref`);--> statement-breakpoint
CREATE INDEX `team_messages_when_idx` ON `team_messages` (`created_at`);