import { Router } from 'express';
import pool from '../config/db.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { addNotification, getBillsSnapshot } from '../utils/roomState.js';
import { sendPushToMember, sendPushToRoom } from '../utils/push.js';
import { nextOf } from '../utils/schedule.js';

const router = Router();

function formatMoney(x) {
  return '₹' + (Math.round((Number(x) || 0) * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

router.get('/', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    return res.json(await getBillsSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  const title = String(req.body?.title || '').trim();
  const amount = Number(req.body?.amount);
  const billType = req.body?.type === 'ind' ? 'ind' : 'sh';

  if (!title || !(amount > 0)) {
    return res.status(400).json({ error: 'Please enter a bill name and amount' });
  }
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [memberRows] = await conn.query(
      'SELECT name FROM members WHERE room_id = ? ORDER BY schedule_order ASC, id ASC',
      [req.auth.roomId]
    );
    const roomMembers = memberRows.map(member => member.name);
    const requested = Array.isArray(req.body?.seq) ? req.body.seq : (Array.isArray(req.body?.sh) ? req.body.sh : []);
    const shares = [...new Set(requested.map(value => String(value || '').trim()).filter(Boolean))];
    if (!shares.length) {
      await conn.rollback();
      return res.status(400).json({ error: billType === 'ind' ? 'Select the individual bill payment sequence' : 'Select at least one member' });
    }
    if (shares.some(member => !roomMembers.includes(member))) {
      await conn.rollback();
      return res.status(400).json({ error: 'Selected bill members must belong to this PG / Mess' });
    }
    const turn = billType === 'ind' ? shares[0] : null;
    const now = Date.now();
    const [ins] = await conn.query(
      `INSERT INTO bills (room_id, title, amount, bill_type, created_by_name, turn_member_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.auth.roomId, title, amount, billType, req.auth.memberName, turn, now]
    );
    for (const [sequenceOrder, mName] of shares.entries()) {
      await conn.query('INSERT INTO bill_shares (bill_id, member_name, paid_at, sequence_order) VALUES (?, ?, NULL, ?)', [
        ins.insertId,
        mName,
        sequenceOrder,
      ]);
    }
    await addNotification(conn, req.auth.roomId, `New bill: ${title} � ${formatMoney(amount)}`, shares);
    await conn.commit();

    const notice = {
      title: 'UpKeep - New Bill Added',
      body: `${title} - ${formatMoney(amount)}`,
      url: '/?page=bills',
    };
    for (const member of shares) sendPushToMember(pool, req.auth.roomId, member, notice).catch(() => {});

    return res.status(201).json(await getBillsSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.patch('/:id', requireAuth, async (req, res, next) => {
  const billId = Number(req.params.id);
  const title = String(req.body?.title || '').trim();
  const amount = Number(req.body?.amount);
  const billType = req.body?.type === 'ind' ? 'ind' : 'sh';

  if (!title || !(amount > 0)) {
    return res.status(400).json({ error: 'Please enter a bill name and amount' });
  }
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM bills WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [billId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Bill not found' });
    }
    const existing = rows[0];
    if (String(existing.created_by_name || '').toLowerCase() !== String(req.auth.memberName || '').toLowerCase()) {
      await conn.rollback();
      return res.status(403).json({ error: 'Only the member who added this bill can edit it.' });
    }
    const [oldShareRows] = await conn.query(
      'SELECT member_name, paid_at, sequence_order FROM bill_shares WHERE bill_id = ? ORDER BY sequence_order ASC, member_name ASC',
      [billId]
    );
    if (existing.last_at != null || oldShareRows.some(share => share.paid_at != null)) {
      await conn.rollback();
      return res.status(409).json({ error: 'This bill cannot be edited after someone has paid.' });
    }
    const [memberRows] = await conn.query(
      'SELECT name FROM members WHERE room_id = ? ORDER BY schedule_order ASC, id ASC',
      [req.auth.roomId]
    );
    const roomMembers = memberRows.map(member => member.name);
    const requested = Array.isArray(req.body?.seq) ? req.body.seq : (Array.isArray(req.body?.sh) ? req.body.sh : []);
    const shares = requested.length
      ? [...new Set(requested.map(value => String(value || '').trim()).filter(Boolean))]
      : oldShareRows.map(share => share.member_name);
    if (!shares.length) {
      await conn.rollback();
      return res.status(400).json({ error: 'No active members are available for this bill.' });
    }
    if (shares.some(member => !roomMembers.includes(member))) {
      await conn.rollback();
      return res.status(400).json({ error: 'Selected bill members must belong to this PG / Mess' });
    }
    const turn = billType === 'ind' ? shares[0] : null;

    await conn.query(
      `UPDATE bills
       SET title = ?, amount = ?, bill_type = ?, turn_member_name = ?,
           paid_by = ?, paid_at = ?, next_member_name = ?
       WHERE id = ? AND room_id = ?`,
      [
        title,
        amount,
        billType,
        turn,
        null,
        null,
        billType === 'ind' ? (shares[1] || shares[0]) : null,
        billId,
        req.auth.roomId,
      ]
    );

    await conn.query('DELETE FROM bill_shares WHERE bill_id = ?', [billId]);
    for (const [sequenceOrder, mName] of shares.entries()) {
      await conn.query('INSERT INTO bill_shares (bill_id, member_name, paid_at, sequence_order) VALUES (?, ?, ?, ?)', [
        billId,
        mName,
        null,
        sequenceOrder,
      ]);
    }
    await addNotification(conn, req.auth.roomId, `Bill updated: ${title} – ${formatMoney(amount)}`);
    await conn.commit();

    return res.json(await getBillsSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  const billId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT id, last_at, created_by_name FROM bills WHERE id = ? AND room_id = ? FOR UPDATE', [billId, req.auth.roomId]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Bill not found' });
    }
    if (String(rows[0].created_by_name || '').toLowerCase() !== String(req.auth.memberName || '').toLowerCase()) {
      await conn.rollback();
      return res.status(403).json({ error: 'Only the member who added this bill can delete it.' });
    }
    const [shares] = await conn.query('SELECT paid_at FROM bill_shares WHERE bill_id = ?', [billId]);
    if (rows[0].last_at != null || shares.some(share => share.paid_at != null)) {
      await conn.rollback();
      return res.status(409).json({ error: 'This bill cannot be deleted after someone has paid.' });
    }
    await conn.query('DELETE FROM bills WHERE id = ? AND room_id = ?', [billId, req.auth.roomId]);
    await conn.commit();
    return res.json(await getBillsSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/pay', requireAuth, async (req, res, next) => {
  const billId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM bills WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [billId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Bill not found' });
    }
    const bill = rows[0];
    if (bill.bill_type !== 'ind' && bill.paid_by) {
      await conn.rollback();
      return res.status(409).json({ error: 'This bill is already paid' });
    }

    const [shareRows] = await conn.query(
      'SELECT member_name, paid_at, sequence_order FROM bill_shares WHERE bill_id = ? ORDER BY sequence_order ASC, member_name ASC FOR UPDATE',
      [billId]
    );
    const shares = shareRows.map((s) => s.member_name);
    const isInd = bill.bill_type === 'ind';
    const me = req.auth.memberName;
    const ts = Date.now();

    const myShare = shareRows.find((share) => share.member_name === me);
    if (!myShare) {
      await conn.rollback();
      return res.status(403).json({ error: 'You are not included in this bill.' });
    }
    if (isInd && bill.turn_member_name !== me) {
      await conn.rollback();
      return res.status(403).json({ error: `It is ${bill.turn_member_name || 'another member'}'s turn for this bill.` });
    }
    if (myShare.paid_at != null) {
      await conn.rollback();
      return res.status(409).json({ error: 'You have already marked this bill paid.' });
    }

    if (isInd) {
      const nextMember = nextOf(shares, me);
      const nextNextMember = nextOf(shares, nextMember);
      await conn.query(
        `INSERT INTO bill_payments (room_id, bill_id, cycle_no, title, amount, bill_type, paid_by, who_json, paid_at)
         VALUES (?, ?, ?, ?, ?, 'ind', ?, ?, ?)`,
        [req.auth.roomId, billId, Number(bill.cycle_no || 0), bill.title, Number(bill.amount), me, JSON.stringify([me]), ts]
      );
      await conn.query('UPDATE bill_shares SET paid_at = NULL WHERE bill_id = ?', [billId]);
      await conn.query(
        `UPDATE bills SET turn_member_name = ?, next_member_name = ?, paid_by = NULL, paid_at = NULL,
                last_by = ?, last_at = ? WHERE id = ?`,
        [nextMember, nextNextMember, me, ts, billId]
      );
      await addNotification(conn, req.auth.roomId, `${me} paid ${bill.title}; next bill turn: ${nextMember}`);
      await conn.commit();
      sendPushToMember(conn, req.auth.roomId, nextMember, {
        title: 'UpKeep · Your Bill Turn',
        body: `${bill.title} — your turn to pay ${formatMoney(bill.amount)}`,
        url: '/?page=bills',
      }).catch(() => {});
      return res.json(await getBillsSnapshot(conn, req.auth.roomId));
    }

    await conn.query('UPDATE bill_shares SET paid_at = ? WHERE bill_id = ? AND member_name = ?', [ts, billId, me]);
    const paymentAmount = isInd ? Number(bill.amount) : Number(bill.amount) / Math.max(1, shares.length);
    await conn.query(
      `INSERT INTO bill_payments (room_id, bill_id, cycle_no, title, amount, bill_type, paid_by, who_json, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.auth.roomId, billId, Number(bill.cycle_no || 0), bill.title, paymentAmount, bill.bill_type, me, JSON.stringify([me]), ts]
    );
    const allPaid = shareRows.every((share) => share.member_name === me || share.paid_at != null);
    if (allPaid) {
      await conn.query('UPDATE bills SET paid_by = ?, paid_at = ? WHERE id = ?', [me, ts, billId]);
      await addNotification(conn, req.auth.roomId, `Bill completed: ${bill.title}`, shares);
    } else {
      await addNotification(conn, req.auth.roomId, `${me} paid ${bill.title} (${formatMoney(paymentAmount)})`, shares);
    }
    await conn.commit();
    return res.json(await getBillsSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/next-cycle', requireAuth, requireAdmin, async (req, res, next) => {
  const billId = Number(req.params.id);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM bills WHERE id = ? AND room_id = ? LIMIT 1 FOR UPDATE',
      [billId, req.auth.roomId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Bill not found' });
    }
    const bill = rows[0];
    if (!bill.paid_by) {
      await conn.rollback();
      return res.status(400).json({ error: 'Bill is not marked paid yet' });
    }

    let newTurn = bill.turn_member_name;
    if (bill.bill_type === 'ind') {
      const [memberRows] = await conn.query(
        'SELECT name FROM members WHERE room_id = ? ORDER BY schedule_order ASC, id ASC',
        [req.auth.roomId]
      );
      const seq = memberRows.map((m) => m.name);
      newTurn = bill.next_member_name || nextOf(seq, bill.turn_member_name);
      await conn.query('DELETE FROM bill_shares WHERE bill_id = ?', [billId]);
      if (newTurn) {
        await conn.query('INSERT INTO bill_shares (bill_id, member_name, paid_at) VALUES (?, ?, NULL)', [
          billId,
          newTurn,
        ]);
      }
    } else {
      await conn.query('UPDATE bill_shares SET paid_at = NULL WHERE bill_id = ?', [billId]);
    }

    await conn.query(
      `UPDATE bills
       SET last_by = ?, last_at = ?, paid_by = NULL, paid_at = NULL, cycle_no = cycle_no + 1,
           turn_member_name = ?, next_member_name = NULL
       WHERE id = ?`,
      [bill.paid_by, bill.paid_at, bill.bill_type === 'ind' ? newTurn : null, billId]
    );
    await addNotification(conn, req.auth.roomId, `New cycle started: ${bill.title}`);
    await conn.commit();

    if (bill.bill_type === 'ind' && newTurn) {
      sendPushToMember(conn, req.auth.roomId, newTurn, {
        title: 'UpKeep – Your Bill Turn',
        body: `${bill.title} – ${formatMoney(bill.amount)}`,
        url: `/bills?billId=${billId}`,
      }).catch(() => {});
    } else {
      sendPushToRoom(conn, req.auth.roomId, {
        title: 'UpKeep – New Bill Cycle',
        body: `${bill.title} – ${formatMoney(bill.amount)}`,
        url: `/bills?billId=${billId}`,
      }).catch(() => {});
    }

    return res.json(await getBillsSnapshot(conn, req.auth.roomId));
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;
