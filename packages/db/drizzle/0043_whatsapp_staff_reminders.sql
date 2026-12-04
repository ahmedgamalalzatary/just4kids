ALTER TABLE `whatsapp_requests` ADD `staff_reminders` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `whatsapp_requests` ADD `staff_reminded_at` datetime(3);