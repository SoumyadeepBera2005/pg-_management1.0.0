import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { generateSessionToken, generateUniqueRoomToken, hashToken } from '../utils/token.js';
import { addNotification, hydrateRoom } from '../utils/roomState.js';

const router = Router();

router.post('/rooms', async (req, res, next) => {
  const roomType = req.body?.roomType === 'Mess' ? 'Mess' : 'PG';
  const roomName = String(req.body?.name || '').trim().slice(0, 120) || `${roomType} Room`;
  let conn;
  try {
    conn = await pool.getConnection();
    const token = await generateUniqueRoomToken(conn);
    await conn.query(
      `INSERT INTO rooms (room_type, token, name, owner_address, address, owner_setup_pending)
       VALUES (?, ?, ?, '', '', TRUE)`,
      [roomType, token, roomName]
    );
    return res.status(201).json({ token, roomType });
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.get('/room-status', async (req, res, next) => {
  try {
    const roomType = req.query.type === 'Mess' ? 'Mess' : 'PG';
    const token = String(req.query.token || '').trim().toUpperCase();
    if (!token) return res.json({ exists: false, ownerSetupPending: false });

    const [rows] = await pool.query(
      'SELECT id, room_type, owner_setup_pending FROM rooms WHERE room_type = ? AND token = ? LIMIT 1',
      [roomType, token]
    );
    if (rows.length === 0) return res.json({ exists: false, ownerSetupPending: false });
    return res.json({
      exists: true,
      ownerSetupPending: Boolean(rows[0].owner_setup_pending),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  const roomType = req.body?.roomType === 'Mess' ? 'Mess' : 'PG';
  const memberName = String(req.body?.memberName || '').trim();
  const contact = String(req.body?.contact || '').trim();
  const token = String(req.body?.token || '').trim().toUpperCase();
  const isCreator = Boolean(req.body?.isCreator);

  if (!memberName) return res.status(400).json({ error: 'Please enter your member name.' });
  if (!/^\d{10}$/.test(contact)) {
    return res.status(400).json({ error: 'Contact number must contain exactly 10 digits.' });
  }
  if (!token) return res.status(400).json({ error: 'Please paste your PG/Mess token.' });

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [roomRows] = await conn.query(
      'SELECT * FROM rooms WHERE room_type = ? AND token = ? LIMIT 1 FOR UPDATE',
      [roomType, token]
    );
    if (roomRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({
        error: 'Invalid token. Please check the PG/Mess selection and token.',
      });
    }
    const room = roomRows[0];

    let setupCompleteNow = false;
    if (room.owner_setup_pending && isCreator) {
      const ownerName = String(req.body?.ownerName || '').trim();
      const ownerContact = String(req.body?.ownerContact || '').trim();
      const address = String(req.body?.address || '').trim();
      const customRoomName = String(req.body?.roomName || '').trim();

      if (!ownerName) {
        await conn.rollback();
        return res.status(400).json({ error: 'Please enter the owner name.' });
      }
      if (!/^\d{10}$/.test(ownerContact)) {
        await conn.rollback();
        return res.status(400).json({ error: 'Owner contact number must contain exactly 10 digits.' });
      }
      if (!address) {
        await conn.rollback();
        return res.status(400).json({ error: 'Please enter the full PG/Mess address.' });
      }

      const finalName = customRoomName || room.name || `${roomType} Room`;
      await conn.query(
        `UPDATE rooms
         SET name = ?, owner_name = ?, owner_contact = ?, address = ?,
             creator_name = ?, owner_setup_pending = FALSE
         WHERE id = ?`,
        [finalName, ownerName, ownerContact, address, memberName, room.id]
      );
      setupCompleteNow = true;
    }

    const [existingMembers] = await conn.query(
      'SELECT id, name FROM members WHERE room_id = ? AND LOWER(name) = LOWER(?) LIMIT 1',
      [room.id, memberName]
    );

    const [phoneOwner] = await conn.query(
      'SELECT id, name FROM members WHERE room_id = ? AND contact = ? LIMIT 1',
      [room.id, contact]
    );

    let memberId;
    let canonicalName = memberName;

    if (existingMembers.length > 0) {
      memberId = existingMembers[0].id;
      canonicalName = existingMembers[0].name;
      if (phoneOwner.length > 0 && phoneOwner[0].id !== memberId) {
        await conn.rollback();
        return res.status(409).json({
          error: 'This contact number is already registered with another member.',
        });
      }
      await conn.query('UPDATE members SET contact = ? WHERE id = ?', [contact, memberId]);
    } else {
      if (phoneOwner.length > 0) {
        await conn.rollback();
        return res.status(409).json({
          error: 'This contact number is already registered with another member.',
        });
      }
      const [maxOrderRows] = await conn.query(
        'SELECT COALESCE(MAX(schedule_order), -1) AS max_order FROM members WHERE room_id = ?',
        [room.id]
      );
      const nextOrder = Number(maxOrderRows[0].max_order) + 1;
      const [ins] = await conn.query(
        `INSERT INTO members (room_id, name, contact, address, schedule_order)
         VALUES (?, ?, ?, '', ?)`,
        [room.id, memberName, contact, nextOrder]
      );
      memberId = ins.insertId;
      await addNotification(conn, room.id, `${memberName} joined ${room.name || roomType}`);
    }

    if (setupCompleteNow || !room.admin_member_id) {
      await conn.query('UPDATE rooms SET admin_member_id = ? WHERE id = ?', [memberId, room.id]);
    }

    const rawSession = generateSessionToken();
    const tokenHash = hashToken(rawSession);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await conn.query(
      'INSERT INTO sessions (room_id, member_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
      [room.id, memberId, tokenHash, expiresAt]
    );

    await conn.commit();

    const state = await hydrateRoom(conn, room.id);
    return res.json({
      sessionToken: rawSession,
      memberName: canonicalName,
      state,
    });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    await conn.query('DELETE FROM sessions WHERE member_id = ? AND room_id = ?', [
      req.auth.memberId,
      req.auth.roomId,
    ]);

    if (req.auth.isAdmin) {
      const [otherMembers] = await conn.query(
        'SELECT id FROM members WHERE room_id = ? AND id != ? ORDER BY schedule_order ASC, id ASC LIMIT 1',
        [req.auth.roomId, req.auth.memberId]
      );
      const nextAdminId = otherMembers[0]?.id || null;
      await conn.query('UPDATE rooms SET admin_member_id = ? WHERE id = ?', [
        nextAdminId,
        req.auth.roomId,
      ]);
    }

    await conn.query(
      `DELETE bs FROM bill_shares bs
       JOIN bills b ON b.id = bs.bill_id
       WHERE b.room_id = ? AND bs.member_name = ?`,
      [req.auth.roomId, req.auth.memberName]
    );
    await conn.query(
      `DELETE cm FROM chore_members cm
       JOIN chores c ON c.id = cm.chore_id
       WHERE c.room_id = ? AND cm.member_name = ?`,
      [req.auth.roomId, req.auth.memberName]
    );
    await conn.query('DELETE FROM members WHERE id = ? AND room_id = ?', [
      req.auth.memberId,
      req.auth.roomId,
    ]);

    const [remainingMembers] = await conn.query(
      'SELECT id FROM members WHERE room_id = ? ORDER BY schedule_order ASC, id ASC LIMIT 1',
      [req.auth.roomId]
    );
    if (remainingMembers.length === 0) {
      await conn.query('DELETE FROM rooms WHERE id = ?', [req.auth.roomId]);
    }

    await conn.commit();
    return res.json({ ok: true, roomDeleted: remainingMembers.length === 0 });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;
