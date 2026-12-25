import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
let noteTableReady = false;

async function ensureNoteTable() {
  if (noteTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS room_note_items (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      room_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(160) NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      created_by_name VARCHAR(120) NOT NULL,
      updated_by_name VARCHAR(120) NOT NULL,
      created_at BIGINT UNSIGNED NOT NULL,
      updated_at BIGINT UNSIGNED NOT NULL,
      KEY ix_room_note_items_room (room_id, updated_at),
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  try {
    await pool.query(`
      INSERT INTO room_note_items (room_id, title, content, created_by_name, updated_by_name, created_at, updated_at)
      SELECT rn.room_id, rn.title, rn.content, rn.created_by_name, rn.updated_by_name, rn.created_at, rn.updated_at
      FROM room_notes rn
      WHERE NOT EXISTS (SELECT 1 FROM room_note_items rni WHERE rni.room_id = rn.room_id)
    `);
  } catch {
    // Old room_notes table may not exist on fresh databases.
  }
  noteTableReady = true;
}

async function fetchRoomNotes(roomId) {
  await ensureNoteTable();
  const [rows] = await pool.query(
    `SELECT id, room_id AS roomId, title, content,
            created_by_name AS createdByName, updated_by_name AS updatedByName,
            created_at AS createdAt, updated_at AS updatedAt
     FROM room_note_items
     WHERE room_id = ?
     ORDER BY updated_at DESC, id DESC`,
    [roomId]
  );
  return rows;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const notes = await fetchRoomNotes(req.auth.roomId);
    res.json({ notes });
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
    await ensureNoteTable();
    const now = Date.now();
    const [result] = await pool.query(
      `INSERT INTO room_note_items
       (room_id, title, content, created_by_name, updated_by_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.auth.roomId, title, content, req.auth.memberName, req.auth.memberName, now, now]
    );
    const notes = await fetchRoomNotes(req.auth.roomId);
    const note = notes.find((item) => Number(item.id) === Number(result.insertId)) || null;
    return res.status(201).json({ note, notes });
  } catch (error) {
    return next(error);
  }
});

router.put('/:id', requireAuth, async (req, res, next) => {
  const noteId = Number(req.params.id);
  if (!Number.isInteger(noteId) || noteId <= 0) {
    return res.status(400).json({ error: 'Invalid note id.' });
  }
  const title = String(req.body?.title || '').trim().slice(0, 160);
  const content = String(req.body?.content || '').trim();
  if (!content || content.length > 5000) {
    return res.status(400).json({ error: 'Enter a note of 1 to 5000 characters.' });
  }
  try {
    await ensureNoteTable();
    const [result] = await pool.query(
      `UPDATE room_note_items
       SET title = ?, content = ?, updated_by_name = ?, updated_at = ?
       WHERE id = ? AND room_id = ?`,
      [title, content, req.auth.memberName, Date.now(), noteId, req.auth.roomId]
    );
    if (!result.affectedRows) {
      return res.status(404).json({ error: 'Note not found.' });
    }
    const notes = await fetchRoomNotes(req.auth.roomId);
    const note = notes.find((item) => Number(item.id) === noteId) || null;
    return res.json({ note, notes });
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  const noteId = Number(req.params.id);
  if (!Number.isInteger(noteId) || noteId <= 0) {
    return res.status(400).json({ error: 'Invalid note id.' });
  }
  try {
    await ensureNoteTable();
    await pool.query('DELETE FROM room_note_items WHERE id = ? AND room_id = ?', [noteId, req.auth.roomId]);
    const notes = await fetchRoomNotes(req.auth.roomId);
    return res.json({ ok: true, notes });
  } catch (error) {
    return next(error);
  }
});

export default router;
