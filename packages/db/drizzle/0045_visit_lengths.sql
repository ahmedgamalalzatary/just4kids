CREATE TABLE `visit_lengths` (
	`children` int NOT NULL,
	`minutes` int NOT NULL,
	`auto_approve` boolean NOT NULL DEFAULT false,
	CONSTRAINT `visit_lengths_children` PRIMARY KEY(`children`)
);
--> statement-breakpoint
ALTER TABLE `areas` ADD `staff_approval` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `default_visit_minutes` int DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `extra_service_minutes` int DEFAULT 60 NOT NULL;--> statement-breakpoint
-- Today's WhatsApp visit lengths: 1 child 1 hour, 2 or 3 children 2 hours.
INSERT INTO `visit_lengths` (`children`, `minutes`, `auto_approve`) VALUES (1, 60, false), (2, 120, false), (3, 120, false);