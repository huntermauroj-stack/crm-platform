CREATE TABLE `agent_activity` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`department` text NOT NULL,
	`job` text,
	`text` text NOT NULL,
	`result` text,
	`status` text DEFAULT 'done' NOT NULL,
	`link` text,
	`source` text DEFAULT 'rapport' NOT NULL,
	`external_id` text,
	`occurred_at` integer DEFAULT (unixepoch()) NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `agent_activity_when_idx` ON `agent_activity` (`occurred_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_activity_ext_idx` ON `agent_activity` (`external_id`);--> statement-breakpoint
CREATE TABLE `approvals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`department` text NOT NULL,
	`gate` text DEFAULT 'other' NOT NULL,
	`title` text NOT NULL,
	`detail` text,
	`cta_label` text,
	`link` text,
	`status` text DEFAULT 'waiting' NOT NULL,
	`source` text DEFAULT 'rapport' NOT NULL,
	`external_id` text,
	`reported_at` integer,
	`decided_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `approvals_status_idx` ON `approvals` (`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `approvals_ext_idx` ON `approvals` (`external_id`);