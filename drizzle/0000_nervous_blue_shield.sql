CREATE TABLE `messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`nonce` text NOT NULL,
	`visitor` text NOT NULL,
	`alias` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`artist` text NOT NULL,
	`sent` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_nonce_unique` ON `messages` (`nonce`);--> statement-breakpoint
CREATE INDEX `recent_by_visitor` ON `messages` (`visitor`,`sent`);--> statement-breakpoint
CREATE INDEX `recent_by_kind` ON `messages` (`kind`,`id`);--> statement-breakpoint
CREATE TABLE `presence` (
	`connection` text PRIMARY KEY NOT NULL,
	`visitor` text NOT NULL,
	`listening` integer NOT NULL,
	`seen` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `active_connections` ON `presence` (`seen`);