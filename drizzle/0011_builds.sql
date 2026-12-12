CREATE TABLE `builds` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`brief` text NOT NULL,
	`folder` text NOT NULL,
	`prefer` text DEFAULT 'auto' NOT NULL,
	`effort` text DEFAULT 'high' NOT NULL,
	`engine` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`progress` text,
	`log` text,
	`result` text,
	`error` text,
	`fallback_reason` text,
	`project_id` integer,
	`started_at` integer,
	`finished_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `builds_when_idx` ON `builds` (`created_at`);