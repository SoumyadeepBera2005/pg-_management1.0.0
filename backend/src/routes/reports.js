import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { addNotification } from '../utils/roomState.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.id, r.subject, r.reason, r.created_at AS createdAt,
              reporter.name AS reporterName
       FROM member_reports r
       JOIN members reporter ON reporter.id = r.reporter_member_id
       WHERE r.room_id = ? AND r.reported_member_id = ?
       ORDER BY r.created_at DESC, r.id DESC`,
      [req.auth.roomId, req.auth.memberId]
    );
    res.json({ reportsOnMe: rows });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  const reportedMemberName = String(req.body?.reportedMemberName || '').trim();
  const subject = String(req.body?.subject || '').trim();
  const reason = String(req.body?.reason || '').trim();
  if (!reportedMemberName) return res.status(400).json({ error: 'Select a member to report.' });
  if (!subject || subject.length > 160) return res.status(400).json({ error: 'Enter a subject of up to 160 characters.' });
  if (!reason || reason.length > 2000) return res.status(400).json({ error: 'Enter a reason of up to 2000 characters.' });

  try {
    const [targets] = await pool.query(
      'SELECT id FROM members WHERE room_id = ? AND name = ? LIMIT 1',
      [req.auth.roomId, reportedMemberName]
    );
    if (!targets.length) return res.status(404).json({ error: 'That member is not in this PG / Mess.' });
    if (Number(targets[0].id) === Number(req.auth.memberId)) {
      return res.status(400).json({ error: 'You cannot report yourself.' });
    }
    await pool.query(
      `INSERT INTO member_reports
       (room_id, reporter_member_id, reported_member_id, subject, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.auth.roomId, req.auth.memberId, targets[0].id, subject, reason, Date.now()]
    );
    await addNotification(
      pool,
      req.auth.roomId,
      `New report from ${req.auth.memberName}: ${subject}`,
      [reportedMemberName]
    );
    res.status(201).json({ ok: true });
  } catch (error) {
    next(error);
  }
});

export default router;
