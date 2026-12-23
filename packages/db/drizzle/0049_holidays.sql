CREATE TABLE `holidays` (
	`date` date NOT NULL,
	`message_ar` varchar(1000) NOT NULL,
	`message_en` varchar(1000),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `holidays_date` PRIMARY KEY(`date`)
);
