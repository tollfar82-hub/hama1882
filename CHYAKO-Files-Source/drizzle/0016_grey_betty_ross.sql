ALTER TABLE `hostedFiles` ADD `downloadActionMode` varchar(16) DEFAULT 'ipa' NOT NULL;--> statement-breakpoint
ALTER TABLE `hostedFiles` ADD `keyInfoLabel` varchar(120);--> statement-breakpoint
ALTER TABLE `hostedFiles` ADD `expirationLabel` varchar(240);