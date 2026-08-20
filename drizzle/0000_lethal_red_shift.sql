CREATE TABLE `daily_states` (
	`owner_email` text NOT NULL,
	`date` text NOT NULL,
	`memory_song_id` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`owner_email`, `date`)
);
--> statement-breakpoint
CREATE TABLE `practice_logs` (
	`owner_email` text NOT NULL,
	`song_id` text NOT NULL,
	`date` text NOT NULL,
	`completed_at` integer NOT NULL,
	PRIMARY KEY(`owner_email`, `song_id`, `date`)
);
--> statement-breakpoint
CREATE INDEX `practice_owner_date_idx` ON `practice_logs` (`owner_email`,`date`);--> statement-breakpoint
CREATE TABLE `songs` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_email` text NOT NULL,
	`title` text NOT NULL,
	`artist` text NOT NULL,
	`stage` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `songs_owner_stage_idx` ON `songs` (`owner_email`,`stage`);