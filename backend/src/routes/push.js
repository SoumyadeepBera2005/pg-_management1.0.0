import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { getVapidPublicKey } from '../utils/push.js';

const router = Router();

router.get('/vapid-public-key', (_req, res) => {
  res.json({ publicKey: getVapidPublicKey() });
});

router.post('/subscribe', requireAuth, async (req, res, next) => {
  const endpoint = String(req.body?.endpoint || '').trim();
  const p256dh = String(req.body?.keys?.p256dh || '').trim();
  const auth = String(req.body?.keys?.auth || '').trim();

  if (!endpoint || !p256dh || !auth) {
    return res.status(400).json({ error: 'Invalid push subscription' });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.query(
      `INSERT INTO push_subscriptions (room_id, member_id, endpoint, p256dh, auth)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE room_id = VALUES(room_id), member_id = VALUES(member_id),
                               p256dh = VALUES(p256dh), auth = VALUES(auth)`,
      [req.auth.roomId, req.auth.memberId, endpoint, p256dh, auth]
    );
    return res.status(201).json({ ok: true });
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;
