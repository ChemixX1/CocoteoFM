CREATE TABLE IF NOT EXISTS `users` (
	`visitor` text PRIMARY KEY NOT NULL,
	`alias` text NOT NULL,
	`character` text DEFAULT 'perfil-1' NOT NULL,
	`ip` text DEFAULT '' NOT NULL,
	`user_agent` text DEFAULT '' NOT NULL,
	`first_seen` integer NOT NULL,
	`last_seen` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `users_last_seen_idx` ON `users` (`last_seen`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `users_ip_idx` ON `users` (`ip`);--> statement-breakpoint
ALTER TABLE `messages` ADD `ip` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `presence` ADD `ip` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `ip` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `receipt_url` text;
