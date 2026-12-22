CREATE TABLE IF NOT EXISTS rooms (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_type ENUM('PG', 'Mess') NOT NULL,
  token CHAR(8) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  owner_name VARCHAR(120) NOT NULL DEFAULT '',
  owner_contact VARCHAR(15) NOT NULL DEFAULT '',
  owner_whatsapp VARCHAR(15) NOT NULL DEFAULT '',
  owner_email VARCHAR(160) NOT NULL DEFAULT '',
  owner_address TEXT NULL,
  address TEXT NOT NULL,
  admin_member_id BIGINT UNSIGNED NULL,
  creator_name VARCHAR(120) NOT NULL DEFAULT '',
  owner_setup_pending BOOLEAN NOT NULL DEFAULT TRUE,
  schedule_index INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS members (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  age VARCHAR(10) NOT NULL DEFAULT '',
  gender VARCHAR(20) NOT NULL DEFAULT '',
  dob VARCHAR(20) NOT NULL DEFAULT '',
  photo_url MEDIUMTEXT NULL,
  contact VARCHAR(15) NOT NULL DEFAULT '',
  wa VARCHAR(15) NOT NULL DEFAULT '',
  email VARCHAR(160) NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  schedule_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_room_member (room_id, name),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bills (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  bill_type ENUM('sh', 'ind') NOT NULL DEFAULT 'sh',
  created_by_name VARCHAR(120) NOT NULL DEFAULT '',
  turn_member_name VARCHAR(120) NULL,
  next_member_name VARCHAR(120) NULL,
  cycle_no INT UNSIGNED NOT NULL DEFAULT 0,
  paid_by VARCHAR(120) NULL,
  paid_at BIGINT NULL,
  last_by VARCHAR(120) NULL,
  last_at BIGINT NULL,
  created_at BIGINT NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bill_shares (
  bill_id BIGINT UNSIGNED NOT NULL,
  member_name VARCHAR(120) NOT NULL,
  sequence_order INT UNSIGNED NOT NULL DEFAULT 0,
  paid_at BIGINT NULL,
  PRIMARY KEY (bill_id, member_name),
  FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bill_payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  bill_id BIGINT UNSIGNED NULL,
  cycle_no INT UNSIGNED NOT NULL DEFAULT 0,
  title VARCHAR(160) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  bill_type ENUM('sh', 'ind') NOT NULL,
  paid_by VARCHAR(120) NOT NULL,
  who_json JSON NOT NULL,
  paid_at BIGINT NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE SET NULL
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chores (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  created_by_member_id BIGINT UNSIGNED NULL,
  name VARCHAR(160) NOT NULL,
  chore_type ENUM('ind', 'sh') NOT NULL DEFAULT 'ind',
  turn_member_name VARCHAR(120) NULL,
  next_member_name VARCHAR(120) NULL,
  handover_status ENUM('draft', 'pending') NULL DEFAULT NULL,
  handover_by_member_id BIGINT UNSIGNED NULL,
  handover_to_member_id BIGINT UNSIGNED NULL,
  last_json JSON NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_member_id) REFERENCES members(id) ON DELETE SET NULL,
  FOREIGN KEY (handover_by_member_id) REFERENCES members(id) ON DELETE SET NULL,
  FOREIGN KEY (handover_to_member_id) REFERENCES members(id) ON DELETE SET NULL
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chore_members (
  chore_id BIGINT UNSIGNED NOT NULL,
  member_name VARCHAR(120) NOT NULL,
  sequence_order INT UNSIGNED NOT NULL DEFAULT 0,
  completed_at BIGINT NULL,
  PRIMARY KEY (chore_id, member_name),
  FOREIGN KEY (chore_id) REFERENCES chores(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chore_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  chore_name VARCHAR(160) NOT NULL,
  chore_type ENUM('ind', 'sh') NOT NULL,
  who_json JSON NOT NULL,
  completed_at BIGINT NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meal_days (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  meal_date CHAR(10) NOT NULL,
  lunch_menu TEXT NOT NULL,
  dinner_menu TEXT NOT NULL,
  lunch_eat_json JSON NOT NULL,
  dinner_eat_json JSON NOT NULL,
  bazaar_submitted_by VARCHAR(120) NOT NULL DEFAULT '',
  bazaar_next_member VARCHAR(120) NOT NULL DEFAULT '',
  bazaar_submitted_at BIGINT NULL,
  UNIQUE KEY uq_room_date (room_id, meal_date),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meal_flow_state (
  room_id BIGINT UNSIGNED PRIMARY KEY,
  sequence_json JSON NOT NULL,
  turn_index INT UNSIGNED NOT NULL DEFAULT 0,
  phase ENUM('meal', 'bazaar') NOT NULL DEFAULT 'meal',
  meal_slots_json JSON NULL,
  bazaar_owner_id BIGINT UNSIGNED NULL,
  handover_by_member_id BIGINT UNSIGNED NULL,
  handover_to_member_id BIGINT UNSIGNED NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (bazaar_owner_id) REFERENCES members(id) ON DELETE SET NULL,
  FOREIGN KEY (handover_by_member_id) REFERENCES members(id) ON DELETE SET NULL,
  FOREIGN KEY (handover_to_member_id) REFERENCES members(id) ON DELETE SET NULL
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meal_entries (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  member_name VARCHAR(120) NOT NULL,
  meal_slot ENUM('Lunch', 'Dinner') NOT NULL,
  meal_date CHAR(10) NOT NULL,
  member_count INT UNSIGNED NOT NULL,
  menu TEXT NOT NULL,
  next_member_name VARCHAR(120) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bazaar_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  member_name VARCHAR(120) NOT NULL,
  items_json JSON NOT NULL,
  total DECIMAL(12,2) NOT NULL,
  next_member_name VARCHAR(120) NOT NULL DEFAULT '',
  completed_at BIGINT NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bazaar_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  meal_day_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  unit VARCHAR(30) NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  FOREIGN KEY (meal_day_id) REFERENCES meal_days(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rules (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  rule_title VARCHAR(160) NOT NULL DEFAULT '',
  rule_text TEXT NOT NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  message VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_endpoint (endpoint(255)),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS task_reminder_deliveries (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  reminder_date DATE NOT NULL,
  time_slot VARCHAR(5) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_task_reminder_delivery (member_id, reminder_date, time_slot),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS room_chat_messages (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NULL,
  member_name VARCHAR(120) NOT NULL,
  message VARCHAR(500) NOT NULL,
  reply_name VARCHAR(120) NULL,
  reply_text VARCHAR(500) NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  KEY ix_room_chat_room_id (room_id, id),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chat_typing (
  room_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  member_name VARCHAR(120) NOT NULL,
  typing_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (room_id, member_id),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS member_reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  reporter_member_id BIGINT UNSIGNED NOT NULL,
  reported_member_id BIGINT UNSIGNED NOT NULL,
  subject VARCHAR(160) NOT NULL,
  reason TEXT NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  KEY ix_member_reports_subject (room_id, reported_member_id, id),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (reporter_member_id) REFERENCES members(id) ON DELETE CASCADE,
  FOREIGN KEY (reported_member_id) REFERENCES members(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
