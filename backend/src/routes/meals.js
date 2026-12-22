import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { addNotification, getMealDay, hydrateRoom } from '../utils/roomState.js';
import { todayKey } from '../utils/schedule.js';

const router = Router();

async function ensureMealFlow(conn, roomId) {
  const [rows] = await conn.query('SELECT sequence_json FROM meal_flow_state WHERE room_id = ? LIMIT 1', [roomId]);
  const [members] = await conn.query('SELECT id, name FROM members WHERE room_id = ? ORDER BY schedule_order, id', [roomId]);
  const defaultSequence = members.map(m => ({ id: Number(m.id), name: m.name }));
  if (!rows.length) {
    await conn.query('INSERT INTO meal_flow_state (room_id, sequence_json) VALUES (?, ?)', [roomId, JSON.stringify(defaultSequence)]);
    return;
  }
  const saved = typeof rows[0].sequence_json === 'object' ? rows[0].sequence_json : JSON.parse(rows[0].sequence_json || '[]');
  if (!Array.isArray(saved) || !saved.length) {
    await conn.query('UPDATE meal_flow_state SET sequence_json = ?, turn_index = 0 WHERE room_id = ?', [JSON.stringify(defaultSequence), roomId]);
  }
}

router.get('/flow', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    await ensureMealFlow(conn, req.auth.roomId);
    const [[state]] = await conn.query('SELECT * FROM meal_flow_state WHERE room_id = ?', [req.auth.roomId]);
    const [members] = await conn.query('SELECT id, name FROM members WHERE room_id = ? ORDER BY schedule_order, id', [req.auth.roomId]);
    const [mealRows] = await conn.query('SELECT id, member_name AS memberName, meal_slot AS slot, member_count AS count, menu, next_member_name AS nextMemberName, created_at AS createdAt FROM meal_entries WHERE room_id = ? ORDER BY created_at DESC, id DESC', [req.auth.roomId]);
    const [bazaarRows] = await conn.query('SELECT id, member_name AS memberName, items_json AS items, total, next_member_name AS nextMemberName, completed_at AS completedAt FROM bazaar_history WHERE room_id = ? ORDER BY completed_at DESC, id DESC', [req.auth.roomId]);
    const parse = value => typeof value === 'object' && value !== null ? value : JSON.parse(value || '[]');
    res.json({ sequence: parse(state.sequence_json), turnIndex: Number(state.turn_index), phase: state.phase,
      mealSlots: state.meal_slots_json ? parse(state.meal_slots_json) : [],
      ownerId: state.bazaar_owner_id ? Number(state.bazaar_owner_id) : null,
      handoverById: state.handover_by_member_id ? Number(state.handover_by_member_id) : null,
      handoverToId: state.handover_to_member_id ? Number(state.handover_to_member_id) : null,
      members, mealHistory: mealRows, bazaarHistory: bazaarRows.map(row => ({ ...row, items: parse(row.items), total: Number(row.total) })) });
  } catch (err) { next(err); } finally { if (conn) conn.release(); }
});

router.put('/flow/sequence', requireAuth, async (req, res, next) => {
  try {
    const sequence = Array.isArray(req.body?.sequence) ? req.body.sequence.map(Number) : [];
    const [members] = await pool.query('SELECT id FROM members WHERE room_id = ?', [req.auth.roomId]);
    const valid = new Set(members.map(m => Number(m.id)));
    if (!sequence.length || new Set(sequence).size !== sequence.length || sequence.some(id => !valid.has(id))) return res.status(400).json({ error: 'Choose at least one current member once in the turn order.' });
    const conn = await pool.getConnection();
    try {
      await ensureMealFlow(conn, req.auth.roomId);
      const [[flow]] = await conn.query('SELECT sequence_json, turn_index FROM meal_flow_state WHERE room_id = ? FOR UPDATE', [req.auth.roomId]);
      const oldSequence = typeof flow.sequence_json === 'object' ? flow.sequence_json : JSON.parse(flow.sequence_json);
      const oldTurnId = Number(oldSequence[Number(flow.turn_index) % Math.max(1, oldSequence.length)]?.id);
      const nextTurnIndex = sequence.includes(oldTurnId) ? sequence.indexOf(oldTurnId) : 0;
      const namesById = new Map(members.map(m => [Number(m.id), '']));
      const [nameRows] = await conn.query('SELECT id, name FROM members WHERE room_id = ?', [req.auth.roomId]);
      nameRows.forEach(m => namesById.set(Number(m.id), m.name));
      const names = sequence.map(id => ({ id, name: namesById.get(id) }));
      await conn.query(`UPDATE meal_flow_state SET sequence_json = ?, turn_index = ?,
        phase = IF(? = 1 AND phase = 'bazaar', 'meal', phase),
        meal_slots_json = IF(? = 1, JSON_ARRAY(), meal_slots_json),
        bazaar_owner_id = IF(? = 1, NULL, bazaar_owner_id),
        handover_by_member_id = IF(? = 1, NULL, handover_by_member_id),
        handover_to_member_id = IF(? = 1, NULL, handover_to_member_id)
        WHERE room_id = ?`, [JSON.stringify(names), nextTurnIndex, sequence.includes(oldTurnId) ? 0 : 1, sequence.includes(oldTurnId) ? 0 : 1,
        sequence.includes(oldTurnId) ? 0 : 1, sequence.includes(oldTurnId) ? 0 : 1, sequence.includes(oldTurnId) ? 0 : 1, req.auth.roomId]);
      res.json({ ok: true });
    } finally { conn.release(); }
  } catch (err) { next(err); }
});

router.post('/flow/meal', requireAuth, async (req, res, next) => {
  const requestedDate = String(req.body?.date || todayKey()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) return res.status(400).json({ error: 'Invalid meal date.' });
  const slot = req.body?.slot === 'Dinner' ? 'Dinner' : req.body?.slot === 'Lunch' ? 'Lunch' : '';
  const count = Number(req.body?.count);
  const menu = String(req.body?.menu || '').trim();
  if (!slot || !Number.isInteger(count) || count < 1 || !menu) return res.status(400).json({ error: 'Choose Lunch or Dinner and enter at least one member and a menu.' });
  let conn;
  try {
    conn = await pool.getConnection(); await conn.beginTransaction(); await ensureMealFlow(conn, req.auth.roomId);
    const [[state]] = await conn.query('SELECT * FROM meal_flow_state WHERE room_id = ? FOR UPDATE', [req.auth.roomId]);
    const seq = typeof state.sequence_json === 'object' ? state.sequence_json : JSON.parse(state.sequence_json);
    const current = seq[Number(state.turn_index) % seq.length];
    if (state.phase !== 'meal' || Number(current?.id) !== Number(req.auth.memberId)) { await conn.rollback(); return res.status(403).json({ error: `It is ${current?.name || 'another member'}'s meal turn.` }); }
    const slots = state.meal_slots_json ? (typeof state.meal_slots_json === 'object' ? state.meal_slots_json : JSON.parse(state.meal_slots_json)) : [];
    if (slots.includes(slot)) { await conn.rollback(); return res.status(409).json({ error: `${slot} has already been added for this turn.` }); }
    const nextSlots = [...slots, slot];
    const nextPhase = nextSlots.length >= 2 ? 'bazaar' : 'meal';
    const nextMealMember = nextSlots.length >= 2 ? seq[(Number(state.turn_index) + 1) % seq.length]?.name || '' : current.name;
    const at = Date.now();
    await conn.query('INSERT INTO meal_entries (room_id, member_id, member_name, meal_slot, meal_date, member_count, menu, next_member_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [req.auth.roomId, req.auth.memberId, req.auth.memberName, slot, requestedDate, count, menu, nextMealMember, at]);
    await conn.query('UPDATE meal_flow_state SET meal_slots_json = ?, phase = ?, bazaar_owner_id = ?, handover_by_member_id = NULL, handover_to_member_id = NULL WHERE room_id = ?', [JSON.stringify(nextSlots), nextPhase, req.auth.memberId, req.auth.roomId]);
    await addNotification(conn, req.auth.roomId, `${req.auth.memberName} added ${slot.toLowerCase()} meal`, [req.auth.memberName]);
    await conn.commit(); res.status(201).json({ ok: true, phase: nextPhase, addedSlots: nextSlots });
  } catch (err) { if (conn) await conn.rollback().catch(() => {}); next(err); } finally { if (conn) conn.release(); }
});

router.post('/flow/handover/start', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection(); await conn.beginTransaction(); await ensureMealFlow(conn, req.auth.roomId);
    const [[state]] = await conn.query('SELECT * FROM meal_flow_state WHERE room_id = ? FOR UPDATE', [req.auth.roomId]);
    if (state.phase !== 'bazaar' || Number(state.bazaar_owner_id) !== Number(req.auth.memberId)) {
      await conn.rollback(); return res.status(403).json({ error: 'This bazaar is not assigned to you.' });
    }
    if (state.handover_by_member_id || state.handover_to_member_id) {
      await conn.rollback(); return res.status(409).json({ error: 'This bazaar handover has already started.' });
    }
    await conn.query('UPDATE meal_flow_state SET handover_by_member_id = ?, handover_to_member_id = NULL WHERE room_id = ?', [req.auth.memberId, req.auth.roomId]);
    await conn.commit(); res.json({ ok: true });
  } catch (err) { if (conn) await conn.rollback().catch(() => {}); next(err); } finally { if (conn) conn.release(); }
});

router.post('/flow/handover', requireAuth, async (req, res, next) => {
  const targetId = Number(req.body?.memberId);
  let conn;
  try {
    conn = await pool.getConnection(); await conn.beginTransaction(); await ensureMealFlow(conn, req.auth.roomId);
    const [[state]] = await conn.query('SELECT * FROM meal_flow_state WHERE room_id = ? FOR UPDATE', [req.auth.roomId]);
    if (state.phase !== 'bazaar' || Number(state.bazaar_owner_id) !== Number(req.auth.memberId) || Number(state.handover_by_member_id) !== Number(req.auth.memberId) || state.handover_to_member_id || !targetId || targetId === Number(req.auth.memberId)) { await conn.rollback(); return res.status(403).json({ error: 'Start the Bazaar handover first and choose another member.' }); }
    const [targets] = await conn.query('SELECT id FROM members WHERE id = ? AND room_id = ?', [targetId, req.auth.roomId]);
    if (!targets.length) { await conn.rollback(); return res.status(404).json({ error: 'Member not found.' }); }
    await conn.query('UPDATE meal_flow_state SET handover_by_member_id = ?, handover_to_member_id = ? WHERE room_id = ?', [req.auth.memberId, targetId, req.auth.roomId]);
    await addNotification(conn, req.auth.roomId, `${req.auth.memberName} handed over today's bazaar`, [String(req.body.memberName || '')]);
    await conn.commit(); res.json({ ok: true });
  } catch (err) { if (conn) await conn.rollback().catch(() => {}); next(err); } finally { if (conn) conn.release(); }
});

router.post('/flow/accept', requireAuth, async (req, res, next) => {
  try {
    const [result] = await pool.query('UPDATE meal_flow_state SET bazaar_owner_id = ?, handover_by_member_id = NULL, handover_to_member_id = NULL WHERE room_id = ? AND phase = \'bazaar\' AND handover_to_member_id = ?', [req.auth.memberId, req.auth.roomId, req.auth.memberId]);
    if (!result.affectedRows) return res.status(403).json({ error: 'No bazaar handover is waiting for you.' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/flow/complete', requireAuth, async (req, res, next) => {
  const requestedDate = String(req.body?.date || todayKey()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) return res.status(400).json({ error: 'Invalid Bazaar date.' });
  let conn;
  try {
    conn = await pool.getConnection(); await conn.beginTransaction();
    const [[state]] = await conn.query('SELECT * FROM meal_flow_state WHERE room_id = ? FOR UPDATE', [req.auth.roomId]);
    if (!state || state.phase !== 'bazaar' || Number(state.bazaar_owner_id) !== Number(req.auth.memberId) || state.handover_by_member_id) { await conn.rollback(); return res.status(403).json({ error: 'This bazaar is not available to complete. Finish or cancel the handover first.' }); }
    const dateStr = requestedDate;
    const [days] = await conn.query('SELECT id FROM meal_days WHERE room_id = ? AND meal_date = ?', [req.auth.roomId, dateStr]);
    if (!days.length) { await conn.rollback(); return res.status(400).json({ error: 'Add at least one bazaar item first.' }); }
    const [items] = await conn.query('SELECT name, category, amount, unit, price FROM bazaar_items WHERE meal_day_id = ? ORDER BY sort_order, id', [days[0].id]);
    if (!items.length) { await conn.rollback(); return res.status(400).json({ error: 'Add at least one bazaar item first.' }); }
    const total = items.reduce((sum, item) => sum + Number(item.price), 0); const at = Date.now();
    const seq = typeof state.sequence_json === 'object' ? state.sequence_json : JSON.parse(state.sequence_json);
    const bazaarOwnerIndex = seq.findIndex(member => Number(member.id) === Number(state.bazaar_owner_id));
    const nextIndex = ((bazaarOwnerIndex >= 0 ? bazaarOwnerIndex : Number(state.turn_index)) + 1) % Math.max(1, seq.length);
    const nextName = seq[nextIndex]?.name || '';
    const [historyInsert] = await conn.query('INSERT INTO bazaar_history (room_id, member_id, member_name, items_json, total, next_member_name, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [req.auth.roomId, req.auth.memberId, req.auth.memberName, JSON.stringify(items), total, nextName, at]);
    await conn.query('DELETE FROM bazaar_items WHERE meal_day_id = ?', [days[0].id]);
    const mealTurnMemberId = Number(seq[Number(state.turn_index) % Math.max(1, seq.length)]?.id || 0);
    if (mealTurnMemberId) {
      await conn.query(
        `UPDATE meal_entries SET next_member_name = ? WHERE room_id = ? AND meal_date = ?
         AND id IN (SELECT id FROM (SELECT id FROM meal_entries WHERE room_id = ? AND meal_date = ? AND member_id = ?
           ORDER BY created_at DESC, id DESC LIMIT 2) AS current_turn_entries)`,
        [nextName, req.auth.roomId, dateStr, req.auth.roomId, dateStr, mealTurnMemberId]
      );
    }
    await conn.query('UPDATE meal_flow_state SET turn_index = ?, phase = \'meal\', meal_slots_json = JSON_ARRAY(), bazaar_owner_id = NULL, handover_by_member_id = NULL, handover_to_member_id = NULL WHERE room_id = ?', [nextIndex, req.auth.roomId]);
    await conn.commit(); res.json({ ok: true, id: historyInsert.insertId, next: nextName, completedAt: at });
  } catch (err) { if (conn) await conn.rollback().catch(() => {}); next(err); } finally { if (conn) conn.release(); }
});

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
    await ensureMealFlow(conn, req.auth.roomId);
    const [[flow]] = await conn.query('SELECT phase, bazaar_owner_id FROM meal_flow_state WHERE room_id = ?', [req.auth.roomId]);
    if (flow.phase !== 'bazaar' || Number(flow.bazaar_owner_id) !== Number(req.auth.memberId)) {
      return res.status(403).json({ error: 'Only the member assigned to today’s Bazaar can add items.' });
    }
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

router.patch('/:date/bazaar/items/:itemId', requireAuth, async (req, res, next) => {
  const name = String(req.body?.name || '').trim(); const amount = Number(req.body?.amount); const price = Number(req.body?.price);
  if (!name || !(amount > 0) || !(price >= 0)) return res.status(400).json({ error: 'Enter item, amount and price.' });
  let conn;
  try {
    conn = await pool.getConnection(); await ensureMealFlow(conn, req.auth.roomId);
    const [[flow]] = await conn.query('SELECT phase, bazaar_owner_id FROM meal_flow_state WHERE room_id = ?', [req.auth.roomId]);
    if (flow.phase !== 'bazaar' || Number(flow.bazaar_owner_id) !== Number(req.auth.memberId)) return res.status(403).json({ error: 'Only the Bazaar owner can edit this list.' });
    await conn.query(`UPDATE bazaar_items bi JOIN meal_days md ON md.id = bi.meal_day_id SET bi.name = ?, bi.amount = ?, bi.unit = ?, bi.price = ? WHERE bi.id = ? AND md.room_id = ? AND md.meal_date = ?`, [name, amount, String(req.body?.unit || 'kg'), price, Number(req.params.itemId), req.auth.roomId, String(req.params.date).slice(0, 10)]);
    return res.json({ mealDay: await getMealDay(conn, req.auth.roomId, String(req.params.date).slice(0, 10)) });
  } catch (err) { next(err); } finally { if (conn) conn.release(); }
});

router.delete('/:date/bazaar/items/:itemId', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection(); await ensureMealFlow(conn, req.auth.roomId);
    const [[flow]] = await conn.query('SELECT phase, bazaar_owner_id FROM meal_flow_state WHERE room_id = ?', [req.auth.roomId]);
    if (flow.phase !== 'bazaar' || Number(flow.bazaar_owner_id) !== Number(req.auth.memberId)) return res.status(403).json({ error: 'Only the Bazaar owner can edit this list.' });
    await conn.query(`DELETE bi FROM bazaar_items bi JOIN meal_days md ON md.id = bi.meal_day_id WHERE bi.id = ? AND md.room_id = ? AND md.meal_date = ?`, [Number(req.params.itemId), req.auth.roomId, String(req.params.date).slice(0, 10)]);
    return res.json({ mealDay: await getMealDay(conn, req.auth.roomId, String(req.params.date).slice(0, 10)) });
  } catch (err) { next(err); } finally { if (conn) conn.release(); }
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
