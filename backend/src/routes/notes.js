import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
let noteTableReady = false;

async function ensureNoteTable() {
  if (noteTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS room_notes (
      room_id BIGINT UNSIGNED PRIMARY KEY,
      title VARCHAR(160) NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      created_by_name VARCHAR(120) NOT NULL,
      updated_by_name VARCHAR(120) NOT NULL,
      created_at BIGINT UNSIGNED NOT NULL,
      updated_at BIGINT UNSIGNED NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  noteTableReady = true;
}

async function fetchRoomNote(roomId) {
  await ensureNoteTable();
  const [rows] = await pool.query(
    `SELECT room_id AS roomId, title, content,
            created_by_name AS createdByName, updated_by_name AS updatedByName,
            created_at AS createdAt, updated_at AS updatedAt
     FROM room_notes WHERE room_id = ? LIMIT 1`,
    [roomId]
  );
  return rows[0] || null;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const note = await fetchRoomNote(req.auth.roomId);
    res.json({ note });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  const title = String(req.body?.title || '').trim().slice(0, 160);
  const content = String(req.body?.content || '').trim();
  if (!content || content.length > 5000) {
    return res.status(400).json({ error: 'Enter a note of 1 to 5000 characters.' });
  }
  try {
    const existing = await fetchRoomNote(req.auth.roomId);
    if (existing) {
      return res.status(409).json({ error: 'A note has already been added. Everyone can edit it.' });
    }
    const now = Date.now();
    await pool.query(
      `INSERT INTO room_notes
       (room_id, title, content, created_by_name, updated_by_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.auth.roomId, title, content, req.auth.memberName, req.auth.memberName, now, now]
    );
    const note = await fetchRoomNote(req.auth.roomId);
    return res.status(201).json({ note });
  } catch (error) {
    return next(error);
  }
});

router.put('/', requireAuth, async (req, res, next) => {
  const title = String(req.body?.title || '').trim().slice(0, 160);
  const content = String(req.body?.content || '').trim();
  if (!content || content.length > 5000) {
    return res.status(400).json({ error: 'Enter a note of 1 to 5000 characters.' });
  }
  try {
    const existing = await fetchRoomNote(req.auth.roomId);
    if (!existing) {
      return res.status(404).json({ error: 'No note has been added yet.' });
    }
    await pool.query(
      `UPDATE room_notes
       SET title = ?, content = ?, updated_by_name = ?, updated_at = ?
       WHERE room_id = ?`,
      [title, content, req.auth.memberName, Date.now(), req.auth.roomId]
    );
    const note = await fetchRoomNote(req.auth.roomId);
    return res.json({ note });
  } catch (error) {
    return next(error);
  }
});

router.delete('/', requireAuth, async (req, res, next) => {
  try {
    await ensureNoteTable();
    await pool.query('DELETE FROM room_notes WHERE room_id = ?', [req.auth.roomId]);
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

export default router;
