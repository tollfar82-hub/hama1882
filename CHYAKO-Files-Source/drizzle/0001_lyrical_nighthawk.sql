CREATE TABLE `hostedFiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(512) NOT NULL,
	`fileSize` bigint NOT NULL,
	`mimeType` varchar(255) NOT NULL,
	`fileKey` varchar(1024) NOT NULL,
	`coverKey` varchar(1024) NOT NULL,
	`coverImageUrl` text NOT NULL,
	`uploadedAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`downloadCount` int NOT NULL DEFAULT 0,
	CONSTRAINT `hostedFiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `hostedFiles_fileKey_unique` UNIQUE(`fileKey`),
	CONSTRAINT `hostedFiles_coverKey_unique` UNIQUE(`coverKey`)
);
