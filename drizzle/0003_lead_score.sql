ALTER TABLE `contacts` ADD `lead_score` integer;--> statement-breakpoint
CREATE INDEX `contacts_score_idx` ON `contacts` (`lead_score`);