ALTER TABLE `siteSettings` ADD `pageMaxWidth` int DEFAULT 1280 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `cardVisualHeight` int DEFAULT 220 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `cardGap` int DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `cardRadius` int DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `cardBorderOpacity` int DEFAULT 45 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `backgroundStrength` int DEFAULT 72 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `glowMode` varchar(16) DEFAULT 'rainbow' NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `glowColor` varchar(16) DEFAULT '#6ee7ff' NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `glowStrength` int DEFAULT 65 NOT NULL;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `glowSpread` int DEFAULT 120 NOT NULL;