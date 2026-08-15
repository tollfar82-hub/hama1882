CREATE TABLE `siteSettings` (
	`id` int NOT NULL,
	`siteTitle` varchar(120) NOT NULL,
	`siteSubtitle` varchar(280) NOT NULL,
	`accentColor` varchar(16) NOT NULL,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `siteSettings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `hostedFiles` ADD `keyInfo` varchar(512);