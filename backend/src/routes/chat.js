import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { sendPushToRoom } from '../utils/push.js';

const router = Router();
const CHAT_EDIT_WINDOW_MS = 60 * 60 * 1000;
const CHAT_DELETE_WINDOW_MS = 24 * 60 * 60 * 1000;

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, member_id AS memberId, member_name AS name, message AS text,
              reply_name AS replyName, reply_text AS replyText, created_at AS createdAt
       FROM room_chat_messages WHERE room_id = ? ORDER BY id DESC LIMIT 100`,
      [req.auth.roomId]
    );
    const [typingRows] = await pool.query(
      `SELECT member_id AS memberId, member_name AS name
       FROM chat_typing
       WHERE room_id = ? AND member_id <> ? AND typing_at >= ?
       ORDER BY member_name`,
      [req.auth.roomId, req.auth.memberId, Date.now() - 7000]
    );
    res.json({ messages: rows.reverse(), typing: typingRows, currentMemberId: req.auth.memberId });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  const message = String(req.body?.text || '').trim();
  if (!message || message.length > 500) {
    return res.status(400).json({ error: 'Message must contain 1 to 500 characters' });
  }
  const replyName = String(req.body?.reply?.name || '').trim().slice(0, 120) || null;
  const replyText = String(req.body?.reply?.text || '').trim().slice(0, 500) || null;
  try {
    const [result] = await pool.query(
      `INSERT INTO room_chat_messages
       (room_id, member_id, member_name, message, reply_name, reply_text, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.auth.roomId, req.auth.memberId, req.auth.memberName, message, replyName, replyText, Date.now()]
    );
    sendPushToRoom(pool, req.auth.roomId, {
      title: `${req.auth.memberName} (Group Chat)`,
      body: message.slice(0, 120),
      url: '/',
    }, req.auth.memberId).catch(() => {});
    res.status(201).json({
      id: result.insertId, memberId: req.auth.memberId, name: req.auth.memberName,
      text: message, replyName, replyText, createdAt: Date.now(),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/typing', requireAuth, async (req, res, next) => {
  try {
    if (req.body?.typing) {
      await pool.query(
        `INSERT INTO chat_typing (room_id, member_id, member_name, typing_at)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE member_name = VALUES(member_name), typing_at = VALUES(typing_at)`,
        [req.auth.roomId, req.auth.memberId, req.auth.memberName, Date.now()]
      );
    } else {
      await pool.query('DELETE FROM chat_typing WHERE room_id = ? AND member_id = ?', [req.auth.roomId, req.auth.memberId]);
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', requireAuth, async (req, res, next) => {
  const messageId = Number(req.params.id);
  const message = String(req.body?.text || '').trim();
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return res.status(400).json({ error: 'Invalid message id' });
  }
  if (!message || message.length > 500) {
    return res.status(400).json({ error: 'Message must contain 1 to 500 characters' });
  }
  try {
    const [rows] = await pool.query(
      'SELECT id, member_id AS memberId, created_at AS createdAt FROM room_chat_messages WHERE id = ? AND room_id = ?',
      [messageId, req.auth.roomId]
    );
    const existing = rows[0];
    if (!existing) {
      return res.status(404).json({ error: 'Message not found' });
    }
    if (Number(existing.memberId) !== Number(req.auth.memberId)) {
      return res.status(403).json({ error: 'You can only edit your own messages' });
    }
    if (Date.now() - Number(existing.createdAt) > CHAT_EDIT_WINDOW_MS) {
      return res.status(403).json({ error: 'Messages can only be edited within 1 hour' });
    }
    await pool.query(
      'UPDATE room_chat_messages SET message = ? WHERE id = ? AND room_id = ? AND member_id = ?',
      [message, messageId, req.auth.roomId, req.auth.memberId]
    );
    return res.json({ ok: true, id: messageId, text: message });
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  const messageId = Number(req.params.id);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return res.status(400).json({ error: 'Invalid message id' });
  }
  try {
    const [rows] = await pool.query(
      'SELECT id, member_id AS memberId, created_at AS createdAt FROM room_chat_messages WHERE id = ? AND room_id = ?',
      [messageId, req.auth.roomId]
    );
    const existing = rows[0];
    if (!existing) {
      return res.status(404).json({ error: 'Message not found' });
    }
    if (Number(existing.memberId) !== Number(req.auth.memberId)) {
      return res.status(403).json({ error: 'You can only delete your own messages' });
    }
    if (Date.now() - Number(existing.createdAt) > CHAT_DELETE_WINDOW_MS) {
      return res.status(403).json({ error: 'Messages can only be deleted within 24 hours' });
    }
    await pool.query(
      'DELETE FROM room_chat_messages WHERE id = ? AND room_id = ? AND member_id = ?',
      [messageId, req.auth.roomId, req.auth.memberId]
    );
    return res.json({ ok: true, id: messageId });
  } catch (error) {
    return next(error);
  }
});

export default router;
