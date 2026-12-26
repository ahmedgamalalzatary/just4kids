CREATE TABLE `whatsapp_web_links` (
	`token_hash` varchar(64) NOT NULL,
	`conversation_id` varchar(36) NOT NULL,
	`flow` json,
	`expires_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `whatsapp_web_links_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
ALTER TABLE `whatsapp_web_links` ADD CONSTRAINT `whatsapp_web_link_conversation_fk` FOREIGN KEY (`conversation_id`) REFERENCES `whatsapp_conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `whatsapp_web_links_conversation_index` ON `whatsapp_web_links` (`conversation_id`);