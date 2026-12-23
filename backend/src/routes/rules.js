import { Router } from 'express';
import pool from '../config/db.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { addNotification, hydrateRoom } from '../utils/roomState.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, COALESCE(NULLIF(rule_title, ''), LEFT(rule_text, 80)) AS title,
              rule_text AS details
       FROM rules WHERE room_id = ? ORDER BY sort_order ASC, id ASC`,
      [req.auth.roomId]
    );
    return res.json({ rules: rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/', requireAuth, requireAdmin, async (req, res, next) => {
  const title = String(req.body?.title || '').trim();
  const details = String(req.body?.details || req.body?.text || '').trim();
  if (!title || title.length > 160) return res.status(400).json({ error: 'Enter a rule title of up to 160 characters.' });
  if (!details || details.length > 5000) return res.status(400).json({ error: 'Enter rule details of up to 5000 characters.' });

  let conn;
  try {
    conn = await pool.getConnection();
    const [maxRows] = await conn.query(
      'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM rules WHERE room_id = ?',
      [req.auth.roomId]
    );
    const sortOrder = Number(maxRows[0].max_order) + 1;
    await conn.query(
      'INSERT INTO rules (room_id, rule_title, rule_text, sort_order) VALUES (?, ?, ?, ?)',
      [req.auth.roomId, title, details, sortOrder]
    );
    await addNotification(conn, req.auth.roomId, `New rule: ${title}`);
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.status(201).json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.patch('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  const ruleId = Number(req.params.id);
  const title = String(req.body?.title || '').trim();
  const details = String(req.body?.details || req.body?.text || '').trim();
  if (!title || title.length > 160) return res.status(400).json({ error: 'Enter a rule title of up to 160 characters.' });
  if (!details || details.length > 5000) return res.status(400).json({ error: 'Enter rule details of up to 5000 characters.' });

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.query('UPDATE rules SET rule_title = ?, rule_text = ? WHERE id = ? AND room_id = ?', [
      title,
      details,
      ruleId,
      req.auth.roomId,
    ]);
    await addNotification(conn, req.auth.roomId, `Rule updated: ${title}`);
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.delete('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  const ruleId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.query('DELETE FROM rules WHERE id = ? AND room_id = ?', [ruleId, req.auth.roomId]);
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;
