import { Router } from 'express';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { addNotification, getChoresSnapshot } from '../utils/roomState.js';
import { sendPushToMember } from '../utils/push.js';
import { nextOf } from '../utils/schedule.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  const name = String(req.body?.name || '').trim();
  const choreType = 'ind';
  const requested = Array.isArray(req.body?.seq) ? req.body.seq : (Array.isArray(req.body?.sh) ? req.body.sh : [req.body?.turn]);
  const members = [...new Set(requested.map(value => String(value || '').trim()).filter(Boolean))];
  const turn = members[0] || null;

  if (!name) return res.status(400).json({ error: 'Please enter a task name' });
  if (members.length === 0) return res.status(400).json({ error: 'Select at least one member' });

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [roomMembers] = await conn.query('SELECT name FROM members WHERE room_id = ?', [req.auth.roomId]);
    const validNames = new Set(roomMembers.map(member => member.name));
    if (members.some(member => !validNames.has(member))) {
      await conn.rollback();
      return res.status(400).json({ error: 'Selected task members must belong to this PG / Mess' });
    }
    const [maxRows] = await conn.query(
      'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM chores WHERE room_id = ?',
      [req.auth.roomId]
    );
    const sortOrder = Number(maxRows[0].max_order) + 1;

    const [ins] = await conn.query(
      `INSERT INTO chores (room_id, created_by_member_id, name, chore_type, turn_member_name, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.auth.roomId, req.auth.memberId, name, choreType, choreType === 'ind' ? turn : null, sortOrder]
    );
    for (const mName of members) {
      await conn.query('INSERT INTO chore_members (chore_id, member_name, sequence_order) VALUES (?, ?, ?)', [ins.insertId, mName, members.indexOf(mName)]);
    }
    await addNotification(conn, req.auth.roomId, `New task: ${name}`, members);
    await conn.commit();

    for (const member of members) sendPushToMember(pool, req.auth.roomId, member, {
      title: 'UpKeep – New Task Added',
      body: `${name}${choreType === 'ind' && turn ? ` · Turn: ${turn}` : ''}`,
      url: `/chores?choreId=${ins.insertId}`,
    }).catch(() => {});

    return res.status(201).json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.patch('/:id', requireAuth, async (req, res, next) => {
  const choreId = Number(req.params.id);
  const name = String(req.body?.name || '').trim();
  const choreType = 'ind';
  const requested = Array.isArray(req.body?.seq) ? req.body.seq : (Array.isArray(req.body?.sh) ? req.body.sh : [req.body?.turn]);
  const members = [...new Set(requested.map(value => String(value || '').trim()).filter(Boolean))];
  const turn = members[0] || null;

  if (!name) return res.status(400).json({ error: 'Please enter a task name' });
  if (members.length === 0) return res.status(400).json({ error: 'Select at least one member' });

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [roomMembers] = await conn.query('SELECT name FROM members WHERE room_id = ?', [req.auth.roomId]);
    const validNames = new Set(roomMembers.map(member => member.name));
    if (members.some(member => !validNames.has(member))) {
      await conn.rollback();
      return res.status(400).json({ error: 'Selected task members must belong to this PG / Mess' });
    }
    const [rows] = await conn.query(
      'SELECT * FROM chores WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [choreId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Task not found' });
    }
    const existing = rows[0];
    if (Number(existing.created_by_member_id) !== Number(req.auth.memberId)) {
      await conn.rollback();
      return res.status(403).json({ error: 'Only the member who added this task can edit it.' });
    }
    const [oldMemberRows] = await conn.query(
      'SELECT member_name, completed_at, sequence_order FROM chore_members WHERE chore_id = ? ORDER BY sequence_order ASC FOR UPDATE',
      [choreId]
    );
    if (existing.last_json != null || existing.handover_status || oldMemberRows.some(member => member.completed_at != null)) {
      await conn.rollback();
      return res.status(409).json({ error: 'This task cannot be edited after work has started.' });
    }
    const oldNames = oldMemberRows.map((x) => x.member_name).join('|');
    const newNames = members.join('|');
    const changed =
      existing.chore_type !== choreType ||
      (choreType === 'ind' && existing.turn_member_name !== turn) ||
      (choreType === 'sh' && oldNames !== newNames);

    await conn.query(
      `UPDATE chores
       SET name = ?, chore_type = ?, turn_member_name = ?, next_member_name = ?
       WHERE id = ? AND room_id = ?`,
      [
        name,
        choreType,
        choreType === 'ind' ? turn : null,
        changed ? null : existing.next_member_name,
        choreId,
        req.auth.roomId,
      ]
    );

    const oldMap = new Map(oldMemberRows.map((x) => [x.member_name, x.completed_at]));
    await conn.query('DELETE FROM chore_members WHERE chore_id = ?', [choreId]);
    for (const mName of members) {
      await conn.query(
        'INSERT INTO chore_members (chore_id, member_name, completed_at, sequence_order) VALUES (?, ?, ?, ?)',
        [choreId, mName, changed ? null : (oldMap.get(mName) ?? null), members.indexOf(mName)]
      );
    }

    await addNotification(conn, req.auth.roomId, `Task updated: ${name}`);
    await conn.commit();

    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  const choreId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT id, created_by_member_id FROM chores WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [choreId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Task not found' });
    }
    if (Number(rows[0].created_by_member_id) !== Number(req.auth.memberId)) {
      await conn.rollback();
      return res.status(403).json({ error: 'Only the member who added this task can delete it.' });
    }
    await conn.query('DELETE FROM chores WHERE id = ? AND room_id = ?', [choreId, req.auth.roomId]);
    await conn.commit();
    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/handover', requireAuth, async (req, res, next) => {
  const choreId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM chores WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [choreId, req.auth.roomId]
    );
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Task not found' });
    }
    const chore = rows[0];
    const [sequence] = await conn.query(
      'SELECT member_name, sequence_order FROM chore_members WHERE chore_id = ? ORDER BY sequence_order ASC, member_name ASC FOR UPDATE',
      [choreId]
    );
    const currentIndex = sequence.findIndex(member => member.member_name === req.auth.memberName);
    if (currentIndex < 0 || chore.turn_member_name !== req.auth.memberName) {
      await conn.rollback();
      return res.status(403).json({ error: 'Only the member whose turn it is can hand over this task.' });
    }
    if (chore.handover_status) {
      await conn.rollback();
      return res.status(409).json({ error: 'This task is already being handed over.' });
    }
    if (sequence.length < 2) {
      await conn.rollback();
      return res.status(400).json({ error: 'Add another member to this task before handing it over.' });
    }
    const nextMember = sequence[(currentIndex + 1) % sequence.length];
    const [targetRows] = await conn.query(
      'SELECT id FROM members WHERE room_id = ? AND name = ? LIMIT 1',
      [req.auth.roomId, nextMember.member_name]
    );
    if (!targetRows.length) {
      await conn.rollback();
      return res.status(409).json({ error: 'The next assigned member is no longer in this PG / Mess.' });
    }
    await conn.query(
      `UPDATE chores SET handover_status = 'draft', handover_by_member_id = ?, handover_to_member_id = ?
       WHERE id = ? AND room_id = ?`,
      [req.auth.memberId, targetRows[0].id, choreId, req.auth.roomId]
    );
    await conn.commit();
    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/delegate', requireAuth, async (req, res, next) => {
  const choreId = Number(req.params.id);
  const targetName = String(req.body?.memberName || '').trim();
  if (!targetName) return res.status(400).json({ error: 'Choose a member to receive this task.' });
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM chores WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [choreId, req.auth.roomId]
    );
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Task not found' });
    }
    const chore = rows[0];
    if (chore.handover_status !== 'draft' || Number(chore.handover_by_member_id) !== Number(req.auth.memberId)) {
      await conn.rollback();
      return res.status(403).json({ error: 'This task is not waiting for your handover.' });
    }
    const [assigned] = await conn.query(
      'SELECT member_name FROM chore_members WHERE chore_id = ? ORDER BY sequence_order ASC, member_name ASC',
      [choreId]
    );
    if (!assigned.some(member => member.member_name === targetName)) {
      await conn.rollback();
      return res.status(400).json({ error: 'Choose a member assigned to this task.' });
    }
    if (targetName === req.auth.memberName) {
      await conn.rollback();
      return res.status(400).json({ error: 'Choose another member to receive this task.' });
    }
    const [targets] = await conn.query(
      'SELECT id FROM members WHERE room_id = ? AND name = ? LIMIT 1',
      [req.auth.roomId, targetName]
    );
    if (!targets.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'That member is no longer in this PG / Mess.' });
    }
    await conn.query(
      `UPDATE chores SET handover_status = 'pending', handover_to_member_id = ?
       WHERE id = ? AND room_id = ?`,
      [targets[0].id, choreId, req.auth.roomId]
    );
    await addNotification(conn, req.auth.roomId, `${req.auth.memberName} handed over “${chore.name}” to ${targetName}`);
    await conn.commit();
    sendPushToMember(pool, req.auth.roomId, targetName, {
      title: 'UpKeep · Task handed over', body: `${req.auth.memberName} handed over “${chore.name}” to you.`,
      url: '/undertaking',
    }).catch(() => {});
    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/accept', requireAuth, async (req, res, next) => {
  const choreId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM chores WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [choreId, req.auth.roomId]
    );
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Task not found' });
    }
    const chore = rows[0];
    if (chore.handover_status !== 'pending' || Number(chore.handover_to_member_id) !== Number(req.auth.memberId)) {
      await conn.rollback();
      return res.status(403).json({ error: 'This task was not handed over to you.' });
    }
    const [sequence] = await conn.query(
      'SELECT member_name FROM chore_members WHERE chore_id = ? ORDER BY sequence_order ASC, member_name ASC',
      [choreId]
    );
    const turnIndex = sequence.findIndex(member => member.member_name === req.auth.memberName);
    if (turnIndex < 0) {
      await conn.rollback();
      return res.status(409).json({ error: 'You are no longer assigned to this task.' });
    }
    const nextName = sequence[(turnIndex + 1) % sequence.length]?.member_name || req.auth.memberName;
    await conn.query(
      `UPDATE chores SET turn_member_name = ?, next_member_name = ?, handover_status = NULL,
       handover_by_member_id = NULL, handover_to_member_id = NULL WHERE id = ? AND room_id = ?`,
      [req.auth.memberName, nextName, choreId, req.auth.roomId]
    );
    await addNotification(conn, req.auth.roomId, `${req.auth.memberName} accepted “${chore.name}” and it is now their turn`);
    await conn.commit();
    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/complete', requireAuth, async (req, res, next) => {
  const choreId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM chores WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [choreId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Task not found' });
    }
    const chore = rows[0];
    if (chore.handover_status) {
      await conn.rollback();
      return res.status(409).json({ error: 'Accept or finish the task handover before marking it complete.' });
    }
    const [cmRows] = await conn.query(
      'SELECT member_name, completed_at, sequence_order FROM chore_members WHERE chore_id = ? ORDER BY sequence_order ASC, member_name ASC FOR UPDATE',
      [choreId]
    );
    const me = req.auth.memberName;
    let myRow = cmRows.find((r) => r.member_name === me);
    if (!myRow && (chore.turn_member_name === me || chore.next_member_name === me || chore.handover_to_name === me)) {
      const nextSeq = cmRows.reduce((max, r) => Math.max(max, Number(r.sequence_order) || 0), -1) + 1;
      await conn.query(
        'INSERT INTO chore_members (chore_id, member_name, sequence_order) VALUES (?, ?, ?)',
        [choreId, me, nextSeq]
      );
      myRow = { member_name: me, completed_at: null, sequence_order: nextSeq };
      cmRows.push(myRow);
    }
    if (!myRow) {
      await conn.rollback();
      return res.status(403).json({ error: 'You are not a member of this task' });
    }
    const currentTurn = chore.turn_member_name || cmRows[0]?.member_name;
    if (currentTurn !== me) {
      await conn.rollback();
      return res.status(403).json({ error: `It is ${currentTurn || 'another member'}'s turn` });
    }
    {
      const ts = Date.now();
      const who = [me];
      const nextIndex = (cmRows.findIndex(row => row.member_name === me) + 1) % cmRows.length;
      const nextMember = cmRows[nextIndex]?.member_name || me;
      await conn.query(`INSERT INTO chore_history (room_id, chore_name, chore_type, who_json, completed_at) VALUES (?, ?, ?, ?, ?)`, [req.auth.roomId, chore.name, chore.chore_type, JSON.stringify(who), ts]);
      await conn.query('UPDATE chore_members SET completed_at = NULL WHERE chore_id = ?', [choreId]);
      await conn.query('UPDATE chores SET chore_type = \'ind\', last_json = ?, turn_member_name = ?, next_member_name = ? WHERE id = ?', [JSON.stringify({ by: who, t: ts }), nextMember, cmRows[(nextIndex + 1) % cmRows.length]?.member_name || nextMember, choreId]);
      await addNotification(conn, req.auth.roomId, `${nextMember}: it is your turn for “${chore.name}”`);
      await conn.commit();
      sendPushToMember(pool, req.auth.roomId, nextMember, { title: 'UpKeep – Your Turn', body: `It is your turn for “${chore.name}”`, url: `/chores?choreId=${choreId}` }).catch(() => {});
      return res.json(await getChoresSnapshot(conn, req.auth.roomId));
    }
    if (myRow.completed_at != null) {
      await conn.rollback();
      return res.status(409).json({ error: 'You have already marked this' });
    }

    const ts = Date.now();
    await conn.query(
      'UPDATE chore_members SET completed_at = ? WHERE chore_id = ? AND member_name = ?',
      [ts, choreId, me]
    );

    let nextTurnPushTarget = null;
    const allDone = cmRows.every((r) => (r.member_name === me ? true : r.completed_at != null));
    if (allDone) {
      const who = cmRows.map((r) => r.member_name);
      await conn.query(
        `INSERT INTO chore_history (room_id, chore_name, chore_type, who_json, completed_at)
         VALUES (?, ?, ?, ?, ?)`,
        [req.auth.roomId, chore.name, chore.chore_type, JSON.stringify(who), ts]
      );

      if (chore.chore_type === 'ind') {
        const [memberRows] = await conn.query(
          'SELECT name FROM members WHERE room_id = ? ORDER BY schedule_order ASC, id ASC',
          [req.auth.roomId]
        );
        const seq = memberRows.map((m) => m.name);
        const nextMember = nextOf(seq, chore.turn_member_name);
        const lastJson = { by: who, t: ts };
        nextTurnPushTarget = nextMember;

        await conn.query(
          `UPDATE chores
           SET last_json = ?, turn_member_name = ?, next_member_name = NULL
           WHERE id = ?`,
          [JSON.stringify(lastJson), nextMember, choreId]
        );
        await conn.query('DELETE FROM chore_members WHERE chore_id = ?', [choreId]);
        if (nextMember) {
          await conn.query(
            'INSERT INTO chore_members (chore_id, member_name, completed_at) VALUES (?, ?, NULL)',
            [choreId, nextMember]
          );
        }
        await addNotification(
          conn,
          req.auth.roomId,
          `${nextMember}: it is your turn for “${chore.name}”`
        );
      } else {
        await addNotification(conn, req.auth.roomId, `Task complete: ${chore.name}`);
      }
    } else {
      await addNotification(conn, req.auth.roomId, `${me} completed their part of “${chore.name}”`);
    }

    await conn.commit();

    if (nextTurnPushTarget) {
      sendPushToMember(pool, req.auth.roomId, nextTurnPushTarget, {
        title: 'UpKeep – Your Turn Today!',
        body: `It is your turn for “${chore.name}”`,
        url: `/chores?choreId=${choreId}`,
      }).catch(() => {});
    }

    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/next-cycle', requireAuth, async (req, res, next) => {
  const choreId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM chores WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [choreId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Task not found' });
    }
    const chore = rows[0];
    const [cmRows] = await conn.query(
      'SELECT member_name, completed_at FROM chore_members WHERE chore_id = ?',
      [choreId]
    );
    const allDone = cmRows.length > 0 && cmRows.every((r) => r.completed_at != null);
    if (!allDone) {
      await conn.rollback();
      return res.status(400).json({ error: 'Task is not complete yet' });
    }

    const lastJson = {
      by: cmRows.map((r) => r.member_name),
      t: Math.max(...cmRows.map((r) => Number(r.completed_at) || 0)),
    };

    let newTurn = chore.turn_member_name;
    if (chore.chore_type === 'ind') {
      const [memberRows] = await conn.query(
        'SELECT name FROM members WHERE room_id = ? ORDER BY schedule_order ASC, id ASC',
        [req.auth.roomId]
      );
      const seq = memberRows.map((m) => m.name);
      newTurn = chore.next_member_name || nextOf(seq, chore.turn_member_name);
      await conn.query('DELETE FROM chore_members WHERE chore_id = ?', [choreId]);
      if (newTurn) {
        await conn.query(
          'INSERT INTO chore_members (chore_id, member_name, completed_at) VALUES (?, ?, NULL)',
          [choreId, newTurn]
        );
      }
    } else {
      await conn.query('UPDATE chore_members SET completed_at = NULL WHERE chore_id = ?', [choreId]);
    }

    await conn.query(
      `UPDATE chores
       SET last_json = ?, turn_member_name = ?, next_member_name = NULL
       WHERE id = ?`,
      [JSON.stringify(lastJson), chore.chore_type === 'ind' ? newTurn : null, choreId]
    );

    await addNotification(conn, req.auth.roomId, `New cycle started: ${chore.name}`);
    await conn.commit();

    return res.json(await getChoresSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;
