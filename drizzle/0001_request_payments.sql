CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`visitor` text NOT NULL,
	`alias` text NOT NULL,
	`song` text NOT NULL,
	`artist` text NOT NULL,
	`method` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reference` text,
	`upload` text,
	`mime` text,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_reference_unique` ON `payments` (`reference`);--> statement-breakpoint
CREATE INDEX `payments_by_visitor` ON `payments` (`visitor`,`created`);--> statement-breakpoint
CREATE INDEX `payments_by_status` ON `payments` (`status`,`created`);--> statement-breakpoint
CREATE TABLE `receipt_parts` (
	`payment` text NOT NULL,
	`part` integer NOT NULL,
	`content` text NOT NULL,
	PRIMARY KEY(`payment`, `part`),
	FOREIGN KEY (`payment`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE cascade
);
