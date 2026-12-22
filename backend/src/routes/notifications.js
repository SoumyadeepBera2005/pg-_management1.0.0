import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, message, created_at FROM notifications WHERE room_id = ? AND (member_id IS NULL OR member_id = ?) ORDER BY id DESC LIMIT 40',
      [req.auth.roomId, req.auth.memberId]
    );
    return res.json({ notifications: rows.map((r) => r.message) });
  } catch (err) {
    return next(err);
  }
});

export default router;
