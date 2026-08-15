CREATE TABLE `ownerUploadEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`eventType` varchar(32) NOT NULL,
	`status` varchar(16) NOT NULL,
	`fileName` varchar(512),
	`fileSize` bigint,
	`detail` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `ownerUploadEvents_id` PRIMARY KEY(`id`)
);
