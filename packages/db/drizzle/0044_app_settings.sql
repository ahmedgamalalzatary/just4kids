CREATE TABLE `app_settings` (
	`id` varchar(16) NOT NULL,
	`late_cancellation_hours` int,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `app_settings_id` PRIMARY KEY(`id`)
);
