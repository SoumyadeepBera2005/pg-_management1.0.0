import { Router } from 'express';
import pool from '../config/db.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { addNotification, hydrateRoom } from '../utils/roomState.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT m.id, m.name, m.age, m.gender, m.dob, m.photo_url AS photoUrl,
              m.contact, m.wa, m.email, m.address, m.schedule_order,
              (m.id = r.admin_member_id) AS isAdmin
       FROM members m
       JOIN rooms r ON r.id = m.room_id
       WHERE m.room_id = ?
       ORDER BY m.schedule_order ASC, m.id ASC`,
      [req.auth.roomId]
    );
    return res.json(rows.map((row) => ({ ...row, isAdmin: Boolean(row.isAdmin) })));
  } catch (err) {
    return next(err);
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Please enter a name' });

  let conn;
  try {
    conn = await pool.getConnection();
    const [dup] = await conn.query(
      'SELECT id FROM members WHERE room_id = ? AND LOWER(name) = LOWER(?) LIMIT 1',
      [req.auth.roomId, name]
    );
    if (dup.length > 0) {
      return res.status(409).json({ error: 'This member already exists' });
    }

    const contact = String(req.body?.contact || '').trim();
    if (contact) {
      const [dupPhone] = await conn.query(
        'SELECT id FROM members WHERE room_id = ? AND contact = ? LIMIT 1',
        [req.auth.roomId, contact]
      );
      if (dupPhone.length > 0) {
        return res.status(409).json({
          error: 'This contact number is already registered with another member.',
        });
      }
    }

    const [maxRows] = await conn.query(
      'SELECT COALESCE(MAX(schedule_order), -1) AS max_order FROM members WHERE room_id = ?',
      [req.auth.roomId]
    );
    const nextOrder = Number(maxRows[0].max_order) + 1;

    await conn.query(
      `INSERT INTO members (room_id, name, age, gender, dob, photo_url, contact, wa, email, address, schedule_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.auth.roomId,
        name,
        String(req.body?.age || '').trim(),
        String(req.body?.gender || '').trim(),
        String(req.body?.dob || '').trim(),
        req.body?.photoUrl ? String(req.body.photoUrl) : null,
        contact,
        String(req.body?.wa || '').trim(),
        String(req.body?.email || '').trim(),
        String(req.body?.address || '').trim(),
        nextOrder,
      ]
    );
    await addNotification(conn, req.auth.roomId, `${name} was added as a member`);
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.status(201).json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.patch('/:id', requireAuth, async (req, res, next) => {
  const targetId = Number(req.params.id);
  if (!req.auth.isAdmin && req.auth.memberId !== targetId) {
    return res.status(403).json({ error: 'You can only update your own profile' });
  }

  const newName = String(req.body?.name || '').trim();
  if (!newName) {
    return res.status(400).json({ error: 'Please enter a name' });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT id, name FROM members WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [targetId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Member not found' });
    }
    const oldName = rows[0].name;

    if (oldName.toLowerCase() !== newName.toLowerCase()) {
      const [dup] = await conn.query(
        'SELECT id FROM members WHERE room_id = ? AND LOWER(name) = LOWER(?) AND id != ? LIMIT 1',
        [req.auth.roomId, newName, targetId]
      );
      if (dup.length > 0) {
        await conn.rollback();
        return res.status(409).json({ error: 'This member name already exists' });
      }
    }

    const contact = String(req.body?.contact || '').trim();
    if (contact) {
      const [dupPhone] = await conn.query(
        'SELECT id FROM members WHERE room_id = ? AND contact = ? AND id != ? LIMIT 1',
        [req.auth.roomId, contact, targetId]
      );
      if (dupPhone.length > 0) {
        await conn.rollback();
        return res.status(409).json({
          error: 'This contact number is already registered with another member.',
        });
      }
    }

    await conn.query(
      `UPDATE members
       SET name = ?, age = ?, gender = ?, dob = ?, photo_url = ?, contact = ?, wa = ?, email = ?, address = ?
       WHERE id = ? AND room_id = ?`,
      [
        newName,
        String(req.body?.age || '').trim(),
        String(req.body?.gender || '').trim(),
        String(req.body?.dob || '').trim(),
        req.body?.photoUrl ? String(req.body.photoUrl) : null,
        contact,
        String(req.body?.wa || '').trim(),
        String(req.body?.email || '').trim(),
        String(req.body?.address || '').trim(),
        targetId,
        req.auth.roomId,
      ]
    );

    if (oldName !== newName) {
      const roomId = req.auth.roomId;
      await conn.query(
        'UPDATE rooms SET creator_name = ? WHERE id = ? AND creator_name = ?',
        [newName, roomId, oldName]
      );
      await conn.query(
        'UPDATE bills SET turn_member_name = ? WHERE room_id = ? AND turn_member_name = ?',
        [newName, roomId, oldName]
      );
      await conn.query(
        'UPDATE bills SET next_member_name = ? WHERE room_id = ? AND next_member_name = ?',
        [newName, roomId, oldName]
      );
      await conn.query(
        'UPDATE bills SET paid_by = ? WHERE room_id = ? AND paid_by = ?',
        [newName, roomId, oldName]
      );
      await conn.query(
        'UPDATE bills SET last_by = ? WHERE room_id = ? AND last_by = ?',
        [newName, roomId, oldName]
      );
      await conn.query(
        `UPDATE bill_shares bs
         JOIN bills b ON b.id = bs.bill_id
         SET bs.member_name = ?
         WHERE b.room_id = ? AND bs.member_name = ?`,
        [newName, roomId, oldName]
      );
      await conn.query(
        'UPDATE chores SET turn_member_name = ? WHERE room_id = ? AND turn_member_name = ?',
        [newName, roomId, oldName]
      );
      await conn.query(
        'UPDATE chores SET next_member_name = ? WHERE room_id = ? AND next_member_name = ?',
        [newName, roomId, oldName]
      );
      await conn.query(
        `UPDATE chore_members cm
         JOIN chores c ON c.id = cm.chore_id
         SET cm.member_name = ?
         WHERE c.room_id = ? AND cm.member_name = ?`,
        [newName, roomId, oldName]
      );
    }

    await conn.commit();
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json({ ...state, updatedMemberName: newName });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.delete('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  const targetId = Number(req.params.id);
  if (targetId === req.auth.memberId) {
    return res.status(400).json({ error: 'Admin cannot delete themselves here. Use Logout instead.' });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT id, name FROM members WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [targetId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Member not found' });
    }
    const targetName = rows[0].name;

    await conn.query('DELETE FROM sessions WHERE member_id = ? AND room_id = ?', [
      targetId,
      req.auth.roomId,
    ]);
    await conn.query(
      `DELETE bs FROM bill_shares bs
       JOIN bills b ON b.id = bs.bill_id
       WHERE b.room_id = ? AND bs.member_name = ?`,
      [req.auth.roomId, targetName]
    );
    await conn.query(
      `DELETE cm FROM chore_members cm
       JOIN chores c ON c.id = cm.chore_id
       WHERE c.room_id = ? AND cm.member_name = ?`,
      [req.auth.roomId, targetName]
    );
    await conn.query('DELETE FROM members WHERE id = ? AND room_id = ?', [
      targetId,
      req.auth.roomId,
    ]);
    await addNotification(conn, req.auth.roomId, `${targetName} was removed by Admin`);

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
