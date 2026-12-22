import { Router } from 'express';
import pool from '../config/db.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { hydrateRoom } from '../utils/roomState.js';

const router = Router();

router.get('/rooms/current', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    const state = await hydrateRoom(conn, req.auth.roomId);
    if (!state) return res.status(404).json({ error: 'Room not found' });
    return res.json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.patch('/rooms/current/address', requireAuth, requireAdmin, async (req, res, next) => {
  const address = String(req.body?.address ?? '').trim();
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.query('UPDATE rooms SET address = ? WHERE id = ?', [address, req.auth.roomId]);
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.put('/schedule', requireAuth, requireAdmin, async (req, res, next) => {
  const seq = Array.isArray(req.body?.seq) ? req.body.seq : [];
  const currentIndex = Math.max(0, Number(req.body?.currentIndex || 0));

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    for (let i = 0; i < seq.length; i += 1) {
      await conn.query(
        'UPDATE members SET schedule_order = ? WHERE room_id = ? AND name = ?',
        [i, req.auth.roomId, seq[i]]
      );
    }
    const safeIdx = seq.length ? currentIndex % seq.length : 0;
    await conn.query('UPDATE rooms SET schedule_index = ? WHERE id = ?', [safeIdx, req.auth.roomId]);
    await conn.commit();

    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json(state);
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;
