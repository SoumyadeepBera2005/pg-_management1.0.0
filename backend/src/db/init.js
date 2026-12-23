import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function initDatabase() {
  const dbName = process.env.DB_NAME || 'prent_db';
  const ssl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined;
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl,
    allowPublicKeyRetrieval: process.env.DB_SSL !== 'true',
    charset: 'utf8mb4',
  });

  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await conn.query(`USE \`${dbName}\``);

    const sql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
    const statements = sql
      .split(/;\s*\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const stmt of statements) {
      await conn.query(stmt);
    }

    const [ownerDetailColumns] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'rooms'
         AND COLUMN_NAME IN ('owner_whatsapp', 'owner_email', 'owner_address')`, [dbName]
    );
    const existingOwnerDetailColumns = new Set(ownerDetailColumns.map(column => column.COLUMN_NAME));
    if (!existingOwnerDetailColumns.has('owner_whatsapp')) {
      await conn.query("ALTER TABLE rooms ADD COLUMN owner_whatsapp VARCHAR(15) NOT NULL DEFAULT '' AFTER owner_contact");
    }
    if (!existingOwnerDetailColumns.has('owner_email')) {
      await conn.query("ALTER TABLE rooms ADD COLUMN owner_email VARCHAR(160) NOT NULL DEFAULT '' AFTER owner_whatsapp");
    }
    if (!existingOwnerDetailColumns.has('owner_address')) {
      await conn.query('ALTER TABLE rooms ADD COLUMN owner_address TEXT NULL AFTER owner_email');
    } else {
      await conn.query('ALTER TABLE rooms MODIFY COLUMN owner_address TEXT NULL');
    }

    const [billHistoryColumns] = await conn.query(
      `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND ((TABLE_NAME = 'bills' AND COLUMN_NAME IN ('cycle_no', 'created_by_name'))
         OR (TABLE_NAME = 'bill_payments' AND COLUMN_NAME IN ('bill_id', 'cycle_no')))`, [dbName]
    );
    const existingBillHistoryColumns = new Set(billHistoryColumns.map(column => `${column.TABLE_NAME}.${column.COLUMN_NAME}`));
    if (!existingBillHistoryColumns.has('bills.cycle_no')) {
      await conn.query('ALTER TABLE bills ADD COLUMN cycle_no INT UNSIGNED NOT NULL DEFAULT 0 AFTER next_member_name');
    }
    if (!existingBillHistoryColumns.has('bills.created_by_name')) {
      await conn.query("ALTER TABLE bills ADD COLUMN created_by_name VARCHAR(120) NOT NULL DEFAULT '' AFTER bill_type");
    }
    if (!existingBillHistoryColumns.has('bill_payments.bill_id')) {
      await conn.query('ALTER TABLE bill_payments ADD COLUMN bill_id BIGINT UNSIGNED NULL AFTER room_id');
    }
    if (!existingBillHistoryColumns.has('bill_payments.cycle_no')) {
      await conn.query('ALTER TABLE bill_payments ADD COLUMN cycle_no INT UNSIGNED NOT NULL DEFAULT 0 AFTER bill_id');
    }
    await conn.query(
      `UPDATE bill_payments p
       JOIN (SELECT room_id, title, bill_type, MAX(id) AS bill_id FROM bills GROUP BY room_id, title, bill_type) b
         ON b.room_id = p.room_id AND b.title = p.title AND b.bill_type = p.bill_type
       SET p.bill_id = b.bill_id
       WHERE p.bill_id IS NULL`
    );
    const [billPaymentBillConstraints] = await conn.query(
      `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bill_payments'
         AND COLUMN_NAME = 'bill_id' AND REFERENCED_TABLE_NAME = 'bills'`, [dbName]
    );
    if (!billPaymentBillConstraints.length) {
      await conn.query('ALTER TABLE bill_payments ADD CONSTRAINT fk_bill_payments_bill FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE SET NULL');
    }


    const [mealFlowColumns] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'meal_flow_state' AND COLUMN_NAME = 'meal_slots_json'`, [dbName]
    );
    if (!mealFlowColumns.length) {
      await conn.query('ALTER TABLE meal_flow_state ADD COLUMN meal_slots_json JSON NULL AFTER phase');
    }
    const [mealEntryColumns] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'meal_entries'
         AND COLUMN_NAME IN ('meal_date', 'next_member_name')`, [dbName]
    );
    const existingMealEntryColumns = new Set(mealEntryColumns.map(column => column.COLUMN_NAME));
    if (!existingMealEntryColumns.has('meal_date')) {
      await conn.query("ALTER TABLE meal_entries ADD COLUMN meal_date CHAR(10) NOT NULL DEFAULT '' AFTER meal_slot");
      await conn.query("UPDATE meal_entries SET meal_date = DATE_FORMAT(FROM_UNIXTIME(created_at / 1000), '%Y-%m-%d') WHERE meal_date = ''");
    }
    if (!existingMealEntryColumns.has('next_member_name')) {
      await conn.query("ALTER TABLE meal_entries ADD COLUMN next_member_name VARCHAR(120) NOT NULL DEFAULT '' AFTER menu");
    }
    const [bazaarHistoryColumns] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bazaar_history' AND COLUMN_NAME = 'next_member_name'`, [dbName]
    );
    if (!bazaarHistoryColumns.length) {
      await conn.query("ALTER TABLE bazaar_history ADD COLUMN next_member_name VARCHAR(120) NOT NULL DEFAULT '' AFTER total");
    }

    const [notificationMemberCols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'notifications' AND COLUMN_NAME = 'member_id'`, [dbName]
    );
    if (!notificationMemberCols.length) {
      await conn.query('ALTER TABLE notifications ADD COLUMN member_id BIGINT UNSIGNED NULL');
      await conn.query('ALTER TABLE notifications ADD CONSTRAINT fk_notifications_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE');
    }

    const [cols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bill_shares' AND COLUMN_NAME = 'paid_at'`,
      [dbName]
    );
    if (cols.length === 0) {
      await conn.query('ALTER TABLE bill_shares ADD COLUMN paid_at BIGINT NULL');
    }

    const [billSequenceCols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bill_shares' AND COLUMN_NAME = 'sequence_order'`,
      [dbName]
    );
    if (billSequenceCols.length === 0) {
      await conn.query('ALTER TABLE bill_shares ADD COLUMN sequence_order INT UNSIGNED NOT NULL DEFAULT 0');
      await conn.query(
        `UPDATE bill_shares bs
         JOIN bills b ON b.id = bs.bill_id
         JOIN members m ON m.room_id = b.room_id AND m.name = bs.member_name
         SET bs.sequence_order = m.schedule_order
         WHERE b.bill_type = 'ind'`
      );
      await conn.query(
        `UPDATE bills b
         SET b.turn_member_name = (
           SELECT bs.member_name FROM bill_shares bs
           WHERE bs.bill_id = b.id
           ORDER BY bs.sequence_order ASC, bs.member_name ASC LIMIT 1
         ), b.paid_by = NULL, b.paid_at = NULL
         WHERE b.bill_type = 'ind'`
      );
    }

    const [memCols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'members' AND COLUMN_NAME IN ('dob', 'photo_url')`,
      [dbName]
    );
    const existingMemCols = new Set(memCols.map((c) => c.COLUMN_NAME));
    if (!existingMemCols.has('dob')) {
      await conn.query("ALTER TABLE members ADD COLUMN dob VARCHAR(20) NOT NULL DEFAULT '' AFTER gender");
    }
    if (!existingMemCols.has('photo_url')) {
      await conn.query('ALTER TABLE members ADD COLUMN photo_url MEDIUMTEXT NULL AFTER dob');
    }

    const [ruleTitleCols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'rules' AND COLUMN_NAME = 'rule_title'`,
      [dbName]
    );
    if (ruleTitleCols.length === 0) {
      await conn.query("ALTER TABLE rules ADD COLUMN rule_title VARCHAR(160) NOT NULL DEFAULT '' AFTER room_id");
    }

    const [choreMemberCols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'chore_members' AND COLUMN_NAME = 'sequence_order'`,
      [dbName]
    );
    if (choreMemberCols.length === 0) {
      await conn.query('ALTER TABLE chore_members ADD COLUMN sequence_order INT UNSIGNED NOT NULL DEFAULT 0');
    }

    const [choreCreatorCols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'chores' AND COLUMN_NAME = 'created_by_member_id'`,
      [dbName]
    );
    const addedChoreCreatorColumn = choreCreatorCols.length === 0;
    if (addedChoreCreatorColumn) {
      await conn.query('ALTER TABLE chores ADD COLUMN created_by_member_id BIGINT UNSIGNED NULL');
    }
    const [creatorConstraints] = await conn.query(
      `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'chores'
         AND COLUMN_NAME = 'created_by_member_id' AND REFERENCED_TABLE_NAME = 'members'`,
      [dbName]
    );
    if (creatorConstraints.length === 0) {
      await conn.query(
        'ALTER TABLE chores ADD CONSTRAINT fk_chores_creator FOREIGN KEY (created_by_member_id) REFERENCES members(id) ON DELETE SET NULL'
      );
    }

    const [handoverCols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'chores'
         AND COLUMN_NAME IN ('handover_status', 'handover_by_member_id', 'handover_to_member_id')`,
      [dbName]
    );
    const existingHandoverCols = new Set(handoverCols.map((column) => column.COLUMN_NAME));
    if (!existingHandoverCols.has('handover_status')) {
      await conn.query("ALTER TABLE chores ADD COLUMN handover_status ENUM('draft', 'pending') NULL DEFAULT NULL");
    }
    if (!existingHandoverCols.has('handover_by_member_id')) {
      await conn.query('ALTER TABLE chores ADD COLUMN handover_by_member_id BIGINT UNSIGNED NULL');
    }
    if (!existingHandoverCols.has('handover_to_member_id')) {
      await conn.query('ALTER TABLE chores ADD COLUMN handover_to_member_id BIGINT UNSIGNED NULL');
    }
    const [handoverConstraints] = await conn.query(
      `SELECT COLUMN_NAME, CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'chores'
         AND REFERENCED_TABLE_NAME = 'members'
         AND COLUMN_NAME IN ('handover_by_member_id', 'handover_to_member_id')`,
      [dbName]
    );
    const constrainedHandoverCols = new Set(handoverConstraints.map((column) => column.COLUMN_NAME));
    if (!constrainedHandoverCols.has('handover_by_member_id')) {
      await conn.query(
        'ALTER TABLE chores ADD CONSTRAINT fk_chores_handover_by FOREIGN KEY (handover_by_member_id) REFERENCES members(id) ON DELETE SET NULL'
      );
    }
    if (!constrainedHandoverCols.has('handover_to_member_id')) {
      await conn.query(
        'ALTER TABLE chores ADD CONSTRAINT fk_chores_handover_to FOREIGN KEY (handover_to_member_id) REFERENCES members(id) ON DELETE SET NULL'
      );
    }
    if (addedChoreCreatorColumn) {
      await conn.query(
        `UPDATE chores c JOIN rooms r ON r.id = c.room_id
         SET c.created_by_member_id = r.admin_member_id
         WHERE r.admin_member_id IS NOT NULL`
      );
    }

    console.log(`Initialized database "${dbName}" with ${statements.length} MySQL tables successfully.`);
  } finally {
    await conn.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  initDatabase().catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
}
