ALTER TABLE `siteSettings` ADD `activeB2Pool` varchar(16) DEFAULT 'primary' NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `b2Pool1WarningBytes` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `b2Pool2WarningBytes` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `b2Pool3WarningBytes` bigint DEFAULT 0 NOT NULL;