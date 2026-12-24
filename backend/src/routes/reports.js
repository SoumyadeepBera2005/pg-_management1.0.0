import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { addNotification } from '../utils/roomState.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.id, r.subject, r.reason, r.created_at AS createdAt,
              r.reporter_member_id AS reporterMemberId,
              r.reported_member_id AS reportedMemberId,
              reporter.name AS reporterName,
              reported.name AS reportedName
       FROM member_reports r
       JOIN members reporter ON reporter.id = r.reporter_member_id
       JOIN members reported ON reported.id = r.reported_member_id
       WHERE r.room_id = ? AND (r.reported_member_id = ? OR r.reporter_member_id = ?)
       ORDER BY r.created_at DESC, r.id DESC`,
      [req.auth.roomId, req.auth.memberId, req.auth.memberId]
    );
    const reportsOnMe = [];
    const outgoingGroups = new Map();
    for (const row of rows) {
      const isIncoming = Number(row.reportedMemberId) === Number(req.auth.memberId);
      if (isIncoming) {
        reportsOnMe.push({
          id: row.id,
          subject: row.subject,
          reason: row.reason,
          createdAt: row.createdAt,
          reporterName: row.reporterName,
          reportedName: row.reportedName,
          direction: 'incoming',
        });
      } else {
        const groupKey = `${row.createdAt}::${row.subject}::${row.reason}`;
        const existing = outgoingGroups.get(groupKey);
        if (existing) {
          if (row.reportedName && !existing.reportedNames.includes(row.reportedName)) {
            existing.reportedNames.push(row.reportedName);
            existing.reportedName = existing.reportedNames.join(', ');
          }
        } else {
          const item = {
            id: row.id,
            subject: row.subject,
            reason: row.reason,
            createdAt: row.createdAt,
            reporterName: row.reporterName,
            reportedName: row.reportedName || '',
            reportedNames: row.reportedName ? [row.reportedName] : [],
            direction: 'outgoing',
          };
          outgoingGroups.set(groupKey, item);
          reportsOnMe.push(item);
        }
      }
    }
    res.json({ reportsOnMe });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  const rawNames = Array.isArray(req.body?.reportedMemberNames)
    ? req.body.reportedMemberNames
    : (req.body?.reportedMemberName ? [req.body.reportedMemberName] : []);
  const targetNames = Array.from(new Set(rawNames.map((n) => String(n || '').trim()).filter(Boolean)));
  const subject = String(req.body?.subject || '').trim();
  const reason = String(req.body?.reason || '').trim();
  if (!targetNames.length) return res.status(400).json({ error: 'Select at least one member to report.' });
  if (!subject || subject.length > 160) return res.status(400).json({ error: 'Enter a subject of up to 160 characters.' });
  if (!reason || reason.length > 2000) return res.status(400).json({ error: 'Enter a reason of up to 2000 characters.' });

  try {
    const [targets] = await pool.query(
      'SELECT id, name FROM members WHERE room_id = ? AND name IN (?)',
      [req.auth.roomId, targetNames]
    );
    if (!targets.length) return res.status(404).json({ error: 'Selected members are not in this PG / Mess.' });
    const validTargets = targets.filter((t) => Number(t.id) !== Number(req.auth.memberId));
    if (!validTargets.length) {
      return res.status(400).json({ error: 'You cannot report yourself.' });
    }
    const createdAt = Date.now();
    const values = validTargets.map((t) => [
      req.auth.roomId,
      req.auth.memberId,
      t.id,
      subject,
      reason,
      createdAt,
    ]);
    await pool.query(
      `INSERT INTO member_reports
       (room_id, reporter_member_id, reported_member_id, subject, reason, created_at)
       VALUES ?`,
      [values]
    );
    await addNotification(
      pool,
      req.auth.roomId,
      `New report from ${req.auth.memberName}: ${subject}`,
      validTargets.map((t) => t.name)
    );
    res.status(201).json({ ok: true, count: validTargets.length });
  } catch (error) {
    next(error);
  }
});

export default router;
