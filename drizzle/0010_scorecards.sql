CREATE TABLE `scorecards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`contact_id` integer,
	`name` text NOT NULL,
	`trade` text NOT NULL,
	`town` text NOT NULL,
	`website` text,
	`picks` text,
	`results` text NOT NULL,
	`total` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE set null
);
