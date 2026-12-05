CREATE TABLE `area_governorates` (
	`area_id` varchar(36) NOT NULL,
	`governorate_id` varchar(36) NOT NULL,
	CONSTRAINT `area_governorates_area_id` PRIMARY KEY(`area_id`)
);
--> statement-breakpoint
CREATE TABLE `area_travel` (
	`area_a` varchar(36) NOT NULL,
	`area_b` varchar(36) NOT NULL,
	`minutes` int NOT NULL,
	CONSTRAINT `area_travel_pk` PRIMARY KEY(`area_a`,`area_b`),
	CONSTRAINT `area_travel_order` CHECK(`area_travel`.`area_a` < `area_travel`.`area_b`)
);
--> statement-breakpoint
CREATE TABLE `barber_bases` (
	`employee_id` varchar(36) NOT NULL,
	`area_id` varchar(36),
	`branch_id` varchar(36),
	CONSTRAINT `barber_bases_employee_id` PRIMARY KEY(`employee_id`),
	CONSTRAINT `barber_base_one_place` CHECK((`barber_bases`.`area_id` IS NULL) <> (`barber_bases`.`branch_id` IS NULL))
);
--> statement-breakpoint
CREATE TABLE `branch_governorates` (
	`branch_id` varchar(36) NOT NULL,
	`governorate_id` varchar(36) NOT NULL,
	CONSTRAINT `branch_governorates_branch_id` PRIMARY KEY(`branch_id`)
);
--> statement-breakpoint
CREATE TABLE `governorate_travel` (
	`governorate_a` varchar(36) NOT NULL,
	`governorate_b` varchar(36) NOT NULL,
	`minutes` int NOT NULL,
	CONSTRAINT `governorate_travel_pk` PRIMARY KEY(`governorate_a`,`governorate_b`),
	CONSTRAINT `governorate_travel_order` CHECK(`governorate_travel`.`governorate_a` <= `governorate_travel`.`governorate_b`)
);
--> statement-breakpoint
CREATE TABLE `governorates` (
	`id` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `governorates_id` PRIMARY KEY(`id`),
	CONSTRAINT `governorates_name_unique` UNIQUE(`name`)
);
--> statement-breakpoint
ALTER TABLE `area_governorates` ADD CONSTRAINT `area_governorate_area_fk` FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `area_governorates` ADD CONSTRAINT `area_governorate_governorate_fk` FOREIGN KEY (`governorate_id`) REFERENCES `governorates`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `area_travel` ADD CONSTRAINT `area_travel_a_fk` FOREIGN KEY (`area_a`) REFERENCES `areas`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `area_travel` ADD CONSTRAINT `area_travel_b_fk` FOREIGN KEY (`area_b`) REFERENCES `areas`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `barber_bases` ADD CONSTRAINT `barber_base_employee_fk` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`account_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `barber_bases` ADD CONSTRAINT `barber_base_area_fk` FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `barber_bases` ADD CONSTRAINT `barber_base_branch_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `branch_governorates` ADD CONSTRAINT `branch_governorate_branch_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `branch_governorates` ADD CONSTRAINT `branch_governorate_governorate_fk` FOREIGN KEY (`governorate_id`) REFERENCES `governorates`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `governorate_travel` ADD CONSTRAINT `governorate_travel_a_fk` FOREIGN KEY (`governorate_a`) REFERENCES `governorates`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `governorate_travel` ADD CONSTRAINT `governorate_travel_b_fk` FOREIGN KEY (`governorate_b`) REFERENCES `governorates`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Starting travel settings (2026-12-05), all editable in the dashboard: Kuwait's six governorates, travel between them in minutes
-- (same governorate 0, neighbours 60, far 120; Capital and Farwaniya to Jahra 60), and each live area or branch matched by name.
INSERT INTO `governorates` (`id`, `name`, `created_at`, `updated_at`) VALUES
('a1000000-0000-4000-8000-000000000001', 'Capital', NOW(3), NOW(3)),
('a1000000-0000-4000-8000-000000000002', 'Hawalli', NOW(3), NOW(3)),
('a1000000-0000-4000-8000-000000000003', 'Farwaniya', NOW(3), NOW(3)),
('a1000000-0000-4000-8000-000000000004', 'Mubarak Al-Kabeer', NOW(3), NOW(3)),
('a1000000-0000-4000-8000-000000000005', 'Ahmadi', NOW(3), NOW(3)),
('a1000000-0000-4000-8000-000000000006', 'Jahra', NOW(3), NOW(3));
--> statement-breakpoint
INSERT INTO `governorate_travel` (`governorate_a`, `governorate_b`, `minutes`) VALUES
('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', 60),
('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000003', 60),
('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000004', 120),
('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000005', 120),
('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000006', 60),
('a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000003', 60),
('a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000004', 60),
('a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000005', 120),
('a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000006', 120),
('a1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000004', 60),
('a1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000005', 60),
('a1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000006', 60),
('a1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000005', 60),
('a1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000006', 120),
('a1000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-000000000006', 120);
--> statement-breakpoint
INSERT INTO `area_governorates` (`area_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000001' FROM `areas` WHERE `name` IN
('Abdullah Alsalem', 'Adailya', 'AlAmiree hospital', 'Bneid Al-Qar', 'Daiya', 'Dasma', 'Doha', 'Faihaa', 'Ghernata', 'Kuwait City', 'Khaldiya', 'Keifan', 'Mansouriya', 'Nahda', 'North west of Sulaibikhat', 'North west solibkhat', 'Nuzha', 'Qadsiya', 'Qairwan', 'Qortuba', 'Rawda', 'Sabah hospital', 'Shamiya', 'Shuwaikh', 'Shuwaikh Residential', 'Solibkhat', 'Surra', 'Yarmouk');
--> statement-breakpoint
INSERT INTO `area_governorates` (`area_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000002' FROM `areas` WHERE `name` IN
('Bayan', 'Bedaa', 'Hawali', 'Hitteen', 'Jaber Alahmed hospital', 'Jaber hospital', 'Jabriya', 'Maidan Hawalli', 'Mishref', 'Mubarak Al-Abdullah (West Mishref)', 'Mubarak AlAbduallah', 'Mubarak alabdulla', 'Mubarak alkabeer hospital', 'Rumaithiya', 'Salam', 'Salmiya', 'Salwa', 'Shaab', 'الشعب', 'Shuhada', 'Sideeq', 'South of Surra', 'South of Surra... Al-Zahraa', 'South of the Surra... Shuhada', 'West Meshrif', 'West Mishref (Mubarak Alabdulla)', 'Zahra');
--> statement-breakpoint
INSERT INTO `area_governorates` (`area_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000003' FROM `areas` WHERE `name` IN
('Abdullah Mubarak', 'Al gleeb', 'Al Omariya', 'Andalus', 'Ardiya', 'Fardous', 'Farwaniya', 'Farwaniya hospital', 'Ishbiliya', 'Jleeb Al-Shuyoukh', 'Kheitan', 'New Farwaniya Hospital', 'New Khaitan', 'Rabiya', 'Rehab', 'Sabah Alnaser', 'South Abdullah Mubarak', 'South Khaitan', 'South kheitan', 'Waldorf Astoria Hotel... Avenues', 'West Abduallah Mubarak', 'West Abdullah Mubarak');
--> statement-breakpoint
INSERT INTO `area_governorates` (`area_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000004' FROM `areas` WHERE `name` IN
('Abu Al-Hasaniya', 'Abufatira', 'Adan', 'Fainatees', 'Masayel', 'Messila', 'Mubarak Al Kabeer', 'Mubarak Alkabeer', 'Qurain', 'Qusour', 'القصور', 'Sabah Alsalem');
--> statement-breakpoint
INSERT INTO `area_governorates` (`area_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000005' FROM `areas` WHERE `name` IN
('Abu Halifa', 'Adan hospital', 'Al-Adan Hospital... Motherhood and Childhoo', 'Al-Daba''iya area', 'Alahmadi', 'Ali sabah Alsalem', 'Daher', 'East Ahmadi', 'Egaila', 'Fahad Alahmed', 'Fahahel', 'Fintas', 'Hadiya', 'Jaber AlAli', 'Mahboula', 'Mangaf', 'Mina Abdullah Chalets', 'North Ahmadi', 'old Adan hospital', 'Om alhayman', 'ام الهيمان', 'Riqqa', 'Sabah Alahmed', 'Sabahiya', 'South Ahmadi');
--> statement-breakpoint
INSERT INTO `area_governorates` (`area_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000006' FROM `areas` WHERE `name` IN
('Al Naseem /Al Jahra', 'Al Qasser/Al Jahra', 'Al-Ayoun / Al-Jahra', 'Al-Jahra', 'Al-Mutlaa', 'Al-Mutlaa residential,N12', 'Al-Naeem/Al-Jahra', 'Al-Othman plots... Al-Jahra', 'Al-Waha...Al-Jahra', 'East of Tayma/Al-Jahra', 'Gahra hospital', 'Jaber Alahmed', 'Jahra', 'Mutlaa', 'المطلاع', 'Naseem gahra', 'Old Gahra', 'Old gahra hospital', 'Old Jahra Hospital', 'saad Abdullah', 'Saad alabdulla', 'Salibya', 'Tayma/Al-Jahra');
--> statement-breakpoint
INSERT INTO `branch_governorates` (`branch_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000005' FROM `branches` WHERE `name` = 'Fahahel salon';
--> statement-breakpoint
INSERT INTO `branch_governorates` (`branch_id`, `governorate_id`) SELECT `id`, 'a1000000-0000-4000-8000-000000000003' FROM `branches` WHERE `name` = 'Farwaniya salon';
