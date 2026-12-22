import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { addNotification, getMealDay, hydrateRoom } from '../utils/roomState.js';
import { todayKey } from '../utils/schedule.js';

const router = Router();

async function ensureMealDayRow(conn, roomId, dateStr) {
  const [rows] = await conn.query(
    'SELECT id FROM meal_days WHERE room_id = ? AND meal_date = ? LIMIT 1',
    [roomId, dateStr]
  );
  if (rows.length > 0) return rows[0].id;

  const [ins] = await conn.query(
    `INSERT INTO meal_days (room_id, meal_date, lunch_menu, dinner_menu, lunch_eat_json, dinner_eat_json)
     VALUES (?, ?, '', '', '[]', '[]')`,
    [roomId, dateStr]
  );
  return ins.insertId;
}

router.get('/history', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT meal_date, lunch_menu, dinner_menu, lunch_eat_json, dinner_eat_json
       FROM meal_days
       WHERE room_id = ?
       ORDER BY meal_date DESC`,
      [req.auth.roomId]
    );
    const parse = (v) => (typeof v === 'object' && v !== null ? v : JSON.parse(v || '[]'));
    const history = rows.map((r) => ({
      date: r.meal_date,
      menu: { l: r.lunch_menu || '', d: r.dinner_menu || '' },
      eat: { l: parse(r.lunch_eat_json), d: parse(r.dinner_eat_json) },
    }));
    return res.json({ history });
  } catch (err) {
    return next(err);
  }
});

router.get('/', requireAuth, async (req, res, next) => {
  const dateStr = String(req.query.date || todayKey()).slice(0, 10);
  let conn;
  try {
    conn = await pool.getConnection();
    const mealDay = await getMealDay(conn, req.auth.roomId, dateStr);
    return res.json({ mealDay });
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.put('/:date/menu', requireAuth, async (req, res, next) => {
  const dateStr = String(req.params.date || todayKey()).slice(0, 10);
  const lunchMenu = String(req.body?.l ?? '');
  const dinnerMenu = String(req.body?.d ?? '');
  let conn;
  try {
    conn = await pool.getConnection();
    await ensureMealDayRow(conn, req.auth.roomId, dateStr);
    await conn.query(
      'UPDATE meal_days SET lunch_menu = ?, dinner_menu = ? WHERE room_id = ? AND meal_date = ?',
      [lunchMenu, dinnerMenu, req.auth.roomId, dateStr]
    );
    const mealDay = await getMealDay(conn, req.auth.roomId, dateStr);
    return res.json({ mealDay });
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.put('/:date/eat', requireAuth, async (req, res, next) => {
  const dateStr = String(req.params.date || todayKey()).slice(0, 10);
  const lunchEat = Array.isArray(req.body?.l) ? req.body.l : [];
  const dinnerEat = Array.isArray(req.body?.d) ? req.body.d : [];
  let conn;
  try {
    conn = await pool.getConnection();
    await ensureMealDayRow(conn, req.auth.roomId, dateStr);
    await conn.query(
      'UPDATE meal_days SET lunch_eat_json = ?, dinner_eat_json = ? WHERE room_id = ? AND meal_date = ?',
      [JSON.stringify(lunchEat), JSON.stringify(dinnerEat), req.auth.roomId, dateStr]
    );
    const mealDay = await getMealDay(conn, req.auth.roomId, dateStr);
    return res.json({ mealDay });
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:date/bazaar/items', requireAuth, async (req, res, next) => {
  const dateStr = String(req.params.date || todayKey()).slice(0, 10);
  const name = String(req.body?.name || '').trim();
  const category = String(req.body?.category || 'Others').trim();
  const amount = Number(req.body?.amount);
  const unit = String(req.body?.unit || 'kg').trim();
  const price = Number(req.body?.price);

  if (!name || !(amount > 0) || !(price >= 0)) {
    return res.status(400).json({ error: 'Enter item, amount and price' });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    const mealDayId = await ensureMealDayRow(conn, req.auth.roomId, dateStr);
    const [maxRows] = await conn.query(
      'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM bazaar_items WHERE meal_day_id = ?',
      [mealDayId]
    );
    const sortOrder = Number(maxRows[0].max_order) + 1;
    await conn.query(
      `INSERT INTO bazaar_items (meal_day_id, name, category, amount, unit, price, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [mealDayId, name, category, amount, unit, price, sortOrder]
    );
    const mealDay = await getMealDay(conn, req.auth.roomId, dateStr);
    return res.status(201).json({ mealDay });
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:date/bazaar/submit', requireAuth, async (req, res, next) => {
  const dateStr = String(req.params.date || todayKey()).slice(0, 10);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [dayRows] = await conn.query(
      'SELECT id FROM meal_days WHERE room_id = ? AND meal_date = ? LIMIT 1 FOR UPDATE',
      [req.auth.roomId, dateStr]
    );
    if (dayRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Add at least one bazaar item' });
    }
    const mealDayId = dayRows[0].id;
    const [itemRows] = await conn.query(
      'SELECT id FROM bazaar_items WHERE meal_day_id = ? LIMIT 1',
      [mealDayId]
    );
    if (itemRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Add at least one bazaar item' });
    }

    const [roomRows] = await conn.query(
      'SELECT schedule_index FROM rooms WHERE id = ? LIMIT 1',
      [req.auth.roomId]
    );
    const [memberRows] = await conn.query(
      'SELECT name FROM members WHERE room_id = ? ORDER BY schedule_order ASC, id ASC',
      [req.auth.roomId]
    );
    const seq = memberRows.map((m) => m.name);
    const own = seq.indexOf(req.auth.memberName);
    const seqT = Number(roomRows[0]?.schedule_index || 0);
    const idx = seq.length ? (own >= 0 ? (own + 1) % seq.length : seqT % seq.length) : -1;
    const nextMember = idx >= 0 ? seq[idx] : 'Not assigned';
    const submittedAt = Date.now();

    await conn.query(
      `UPDATE meal_days
       SET bazaar_submitted_by = ?, bazaar_next_member = ?, bazaar_submitted_at = ?
       WHERE id = ?`,
      [req.auth.memberName, nextMember, submittedAt, mealDayId]
    );
    await addNotification(conn, req.auth.roomId, `Bazaar list submitted by ${req.auth.memberName}`);
    await conn.commit();

    const mealDay = await getMealDay(conn, req.auth.roomId, dateStr);
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json({ mealDay, state });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;
