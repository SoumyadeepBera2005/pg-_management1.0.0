import pool from '../config/db.js';
import { sendPushToMember } from './push.js';

const timezone = 'Asia/Kolkata';
const reminderSlots = new Set(['08:00', '20:00']);
let running = false;

function localClock(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

function localDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

async function deliverSlot(slot, day) {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(
      `SELECT c.room_id, c.name AS task_name, m.id AS member_id, m.name AS member_name
       FROM chores c
       JOIN chore_members cm ON cm.chore_id = c.id
       JOIN members m ON m.room_id = c.room_id AND LOWER(m.name) = LOWER(
         COALESCE(c.turn_member_name, (
           SELECT cm0.member_name FROM chore_members cm0
           WHERE cm0.chore_id = c.id
           ORDER BY cm0.sequence_order ASC, cm0.member_name ASC LIMIT 1
         ))
       ) AND LOWER(cm.member_name) = LOWER(m.name)
       WHERE EXISTS (
         SELECT 1 FROM push_subscriptions ps
         WHERE ps.room_id = c.room_id AND ps.member_id = m.id
       )
       ORDER BY c.room_id, m.id, c.sort_order, c.id`
    );

    const groups = new Map();
    for (const row of rows) {
      const key = `${row.room_id}:${row.member_id}`;
      if (!groups.has(key)) groups.set(key, { roomId: row.room_id, memberId: row.member_id, memberName: row.member_name, tasks: [] });
      groups.get(key).tasks.push(row.task_name);
    }

    for (const group of groups.values()) {
      const [result] = await conn.query(
        `INSERT IGNORE INTO task_reminder_deliveries (room_id, member_id, reminder_date, time_slot)
         VALUES (?, ?, ?, ?)`,
        [group.roomId, group.memberId, day, slot]
      );
      if (!result.affectedRows) continue;
      await sendPushToMember(conn, group.roomId, group.memberName, {
        title: 'UpKeep · Your task turn today',
        body: group.tasks.length === 1
          ? `Today it is your turn: ${group.tasks[0]}`
          : `Today it is your turn for ${group.tasks.length} tasks: ${group.tasks.join(', ')}`,
        url: '/?page=mytasks',
      }).catch(error => console.warn('Could not send task reminder push:', error.message));
    }
  } finally {
    conn.release();
  }
}

export async function runTaskReminderTick(now = new Date()) {
  const clock = localClock(now);
  const slot = `${clock.hour}:00`;
  if (!reminderSlots.has(slot) || Number(clock.minute) > 4 || running) return;
  running = true;
  try {
    await deliverSlot(slot, localDate(now));
  } catch (error) {
    console.warn('Task reminder scheduler tick failed:', error.message);
  } finally {
    running = false;
  }
}

export function startTaskReminderScheduler() {
  runTaskReminderTick().catch(() => {});
  setInterval(() => runTaskReminderTick().catch(() => {}), 30_000).unref?.();
}
