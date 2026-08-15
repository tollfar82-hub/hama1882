ALTER TABLE `hostedFiles` ADD `previewVideoKey` varchar(1024);--> statement-breakpoint
ALTER TABLE `hostedFiles` ADD `previewVideoUrl` text;--> statement-breakpoint
ALTER TABLE `hostedFiles` ADD CONSTRAINT `hostedFiles_previewVideoKey_unique` UNIQUE(`previewVideoKey`);