CREATE TABLE `webPushSubscriptions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`endpoint` varchar(2048) NOT NULL,
	`p256dh` varchar(512) NOT NULL,
	`auth` varchar(512) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `webPushSubscriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `webPushSubscriptions_endpoint_unique` UNIQUE(`endpoint`)
);
--> statement-breakpoint
ALTER TABLE `hostedFiles` ADD `expirationNotifiedAt` timestamp;