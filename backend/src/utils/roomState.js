import { todayKey } from './schedule.js';
import pool from '../config/db.js';
import { sendPushToMember, sendPushToRoom } from './push.js';

function parseJson(val, fallback) {
  if (val == null) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export async function addNotification(conn, roomId, message, targetNames = null) {
  const cleanMsg = String(message).slice(0, 255);
  const names = targetNames == null ? [null] : [...new Set((Array.isArray(targetNames) ? targetNames : [targetNames]).filter(Boolean))];
  if (!names.length) return;
  for (const name of names) {
    const [members] = name ? await conn.query('SELECT id FROM members WHERE room_id = ? AND LOWER(name) = LOWER(?) LIMIT 1', [roomId, name]) : [[]];
    if (name && !members.length) continue;
    await conn.query('INSERT INTO notifications (room_id, member_id, message) VALUES (?, ?, ?)',
      [roomId, members[0]?.id || null, cleanMsg]);
  }
  if (targetNames == null) {
    sendPushToRoom(pool, roomId, { title: 'UpKeep', body: cleanMsg, url: '/' }).catch(() => {});
  } else {
    names.forEach(name => {
      sendPushToMember(pool, roomId, name, { title: 'UpKeep', body: cleanMsg, url: '/' }).catch(() => {});
    });
  }
}

export async function getMealDay(conn, roomId, dateStr = todayKey()) {
  const [dayRows] = await conn.query(
    `SELECT id, meal_date, lunch_menu, dinner_menu, lunch_eat_json, dinner_eat_json,
            bazaar_submitted_by, bazaar_next_member, bazaar_submitted_at
     FROM meal_days
     WHERE room_id = ? AND meal_date = ?
     LIMIT 1`,
    [roomId, dateStr]
  );

  if (dayRows.length === 0) {
    return {
      date: dateStr,
      menu: { l: '', d: '' },
      eat: { l: [], d: [] },
      bazaar: { items: [], submittedBy: '', nextMember: '', submittedAt: null },
    };
  }

  const day = dayRows[0];
  const [itemRows] = await conn.query(
    `SELECT id, name, category, amount, unit, price
     FROM bazaar_items
     WHERE meal_day_id = ?
     ORDER BY sort_order ASC, id ASC`,
    [day.id]
  );

  return {
    date: day.meal_date,
    menu: { l: day.lunch_menu || '', d: day.dinner_menu || '' },
    eat: {
      l: parseJson(day.lunch_eat_json, []),
      d: parseJson(day.dinner_eat_json, []),
    },
    bazaar: {
      items: itemRows.map((x) => ({
        id: x.id,
        name: x.name,
        category: x.category,
        amount: Number(x.amount),
        unit: x.unit,
        price: Number(x.price),
      })),
      submittedBy: day.bazaar_submitted_by || '',
      nextMember: day.bazaar_next_member || '',
      submittedAt: day.bazaar_submitted_at ? Number(day.bazaar_submitted_at) : null,
    },
  };
}

export async function getBillsSnapshot(conn, roomId) {
  const [bills] = await conn.query('SELECT * FROM bills WHERE room_id = ? ORDER BY id ASC', [roomId]);
  const [shares] = await conn.query(
    `SELECT bs.bill_id, bs.member_name, bs.paid_at, bs.sequence_order FROM bill_shares bs
     JOIN bills b ON b.id = bs.bill_id WHERE b.room_id = ?
     ORDER BY bs.bill_id ASC, bs.sequence_order ASC, bs.member_name ASC`, [roomId]
  );
  const [payments] = await conn.query(
    `SELECT p.*, COALESCE(p.bill_id, (
       SELECT b.id FROM bills b
       WHERE b.room_id = p.room_id AND b.title = p.title AND b.bill_type = p.bill_type
       ORDER BY b.id DESC LIMIT 1
     )) AS related_bill_id
     FROM bill_payments p WHERE p.room_id = ? ORDER BY p.paid_at ASC, p.id ASC`, [roomId]
  );
  const byBill = new Map();
  for (const share of shares) {
    if (!byBill.has(share.bill_id)) byBill.set(share.bill_id, { members: [], paid: {} });
    const item = byBill.get(share.bill_id);
    item.members.push(share.member_name);
    if (share.paid_at != null) item.paid[share.member_name] = Number(share.paid_at);
  }
  return {
    bills: bills.map(bill => {
      const share = byBill.get(bill.id) || { members: [], paid: {} };
      return { id: bill.id, t: bill.title, a: Number(bill.amount), d: Number(bill.created_at), type: bill.bill_type,
        sh: share.members, paidShares: share.paid, by: bill.created_by_name || '', turn: bill.turn_member_name || undefined,
        next: bill.next_member_name || undefined,
        paid: bill.paid_by ? { by: bill.paid_by, t: Number(bill.paid_at) } : null,
        last: bill.last_by ? { by: bill.last_by, t: Number(bill.last_at) } : null };
    }),
    billPayments: payments.map(payment => ({ id: payment.id, billId: payment.related_bill_id || null,
      cycleNo: Number(payment.cycle_no || 0), t: payment.title, a: Number(payment.amount),
      type: payment.bill_type, by: payment.paid_by, who: parseJson(payment.who_json, []), ts: Number(payment.paid_at) })),
  };
}

export async function getChoresSnapshot(conn, roomId) {
  const [chores] = await conn.query(
    `SELECT c.*, creator.name AS created_by_name,
            handover_by.name AS handover_by_name, handover_to.name AS handover_to_name
     FROM chores c LEFT JOIN members creator ON creator.id = c.created_by_member_id
     LEFT JOIN members handover_by ON handover_by.id = c.handover_by_member_id
     LEFT JOIN members handover_to ON handover_to.id = c.handover_to_member_id
     WHERE c.room_id = ? ORDER BY c.sort_order ASC, c.id ASC`,
    [roomId]
  );
  const [members] = await conn.query(
    `SELECT cm.chore_id, cm.member_name, cm.completed_at, cm.sequence_order
     FROM chore_members cm JOIN chores c ON c.id = cm.chore_id
     WHERE c.room_id = ? ORDER BY c.sort_order ASC, c.id ASC, cm.sequence_order ASC, cm.member_name ASC`, [roomId]
  );
  const [history] = await conn.query('SELECT * FROM chore_history WHERE room_id = ? ORDER BY completed_at ASC, id ASC', [roomId]);
  const memberMap = new Map();
  for (const member of members) {
    if (!memberMap.has(member.chore_id)) memberMap.set(member.chore_id, []);
    memberMap.get(member.chore_id).push(member);
  }
  return {
    chores: chores.map(chore => {
      const assigned = memberMap.get(chore.id) || [];
      const done = Object.fromEntries(assigned.filter(member => member.completed_at != null)
        .map(member => [member.member_name, Number(member.completed_at)]));
      return { id: chore.id, n: chore.name, type: chore.chore_type, createdByMemberId: chore.created_by_member_id,
        createdByName: chore.created_by_name || '', sh: assigned.map(member => member.member_name),
        done, turn: chore.turn_member_name || undefined, next: chore.next_member_name || undefined,
        handoverStatus: chore.handover_status || null, handoverByMemberId: chore.handover_by_member_id || null,
        handoverByName: chore.handover_by_name || '', handoverToMemberId: chore.handover_to_member_id || null,
        handoverToName: chore.handover_to_name || '',
        part: done, last: parseJson(chore.last_json, null) };
    }),
    choreHistory: history.map(item => ({ id: item.id, c: item.chore_name, type: item.chore_type,
      who: parseJson(item.who_json, []), t: Number(item.completed_at) })),
  };
}

export async function hydrateRoom(conn, roomId) {
  const [roomRows] = await conn.query(
    `SELECT r.*, am.name AS admin_name
     FROM rooms r
     LEFT JOIN members am ON am.id = r.admin_member_id
     WHERE r.id = ?
     LIMIT 1`,
    [roomId]
  );
  if (roomRows.length === 0) return null;
  const r = roomRows[0];

  const [
    [memberRows],
    [billRows],
    [billShareRows],
    [paymentRows],
    [choreRows],
    [choreMemberRows],
    [choreHistoryRows],
    [ruleRows],
    [noteRows],
    mealDay,
  ] = await Promise.all([
    pool.query(
      `SELECT id, name, age, gender, dob, photo_url, contact, wa, email, address, schedule_order
       FROM members
       WHERE room_id = ?
       ORDER BY schedule_order ASC, id ASC`,
      [roomId]
    ),
    pool.query(`SELECT * FROM bills WHERE room_id = ? ORDER BY id ASC`, [roomId]),
    pool.query(
      `SELECT bs.bill_id, bs.member_name, bs.paid_at
       FROM bill_shares bs
       JOIN bills b ON b.id = bs.bill_id
       WHERE b.room_id = ?`,
      [roomId]
    ),
    pool.query(`SELECT * FROM bill_payments WHERE room_id = ? ORDER BY paid_at ASC, id ASC`, [roomId]),
    pool.query(
      `SELECT c.*, creator.name AS created_by_name
       FROM chores c LEFT JOIN members creator ON creator.id = c.created_by_member_id
       WHERE c.room_id = ? ORDER BY c.sort_order ASC, c.id ASC`,
      [roomId]
    ),
    pool.query(
      `SELECT cm.chore_id, cm.member_name, cm.completed_at, cm.sequence_order
       FROM chore_members cm
       JOIN chores c ON c.id = cm.chore_id
       WHERE c.room_id = ?`,
      [roomId]
    ),
    pool.query(`SELECT * FROM chore_history WHERE room_id = ? ORDER BY completed_at ASC, id ASC`, [roomId]),
    pool.query(`SELECT id, rule_title, rule_text FROM rules WHERE room_id = ? ORDER BY sort_order ASC, id ASC`, [roomId]),
    pool.query(`SELECT id, message, created_at FROM notifications WHERE room_id = ? ORDER BY id DESC LIMIT 40`, [roomId]),
    getMealDay(pool, roomId, todayKey()),
  ]);

  const shareMap = new Map();
  const sharePaidMap = new Map();
  for (const s of billShareRows) {
    if (!shareMap.has(s.bill_id)) shareMap.set(s.bill_id, []);
    shareMap.get(s.bill_id).push(s.member_name);
    if (!sharePaidMap.has(s.bill_id)) sharePaidMap.set(s.bill_id, {});
    if (s.paid_at != null) {
      sharePaidMap.get(s.bill_id)[s.member_name] = Number(s.paid_at);
    }
  }

  const choreMemberMap = new Map();
  for (const cm of choreMemberRows) {
    if (!choreMemberMap.has(cm.chore_id)) choreMemberMap.set(cm.chore_id, []);
    choreMemberMap.get(cm.chore_id).push(cm);
  }

  const seq = memberRows.map((m) => m.name);
  const seqT = seq.length ? Number(r.schedule_index || 0) % seq.length : 0;

  return {
    room: {
      id: r.id,
      type: r.room_type,
      token: r.token,
      name: r.name,
      owner: r.owner_name,
      ownerContact: r.owner_contact,
      ownerDetails: {
        name: r.owner_name || '',
        phone: r.owner_contact || '',
        whatsapp: r.owner_whatsapp || '',
        email: r.owner_email || '',
        address: r.owner_address || '',
      },
      address: r.address,
      admin: r.admin_name || '',
      creatorName: r.creator_name,
      ownerSetupPending: Boolean(r.owner_setup_pending),
      seqT,
    },
    members: memberRows.map((m) => ({
      id: m.id,
      name: m.name,
      age: m.age,
      gender: m.gender,
      dob: m.dob || '',
      photoUrl: m.photo_url || '',
      contact: m.contact,
      wa: m.wa,
      email: m.email,
      address: m.address,
      scheduleOrder: m.schedule_order,
    })),
    schedule: {
      seq,
      currentIndex: seqT,
    },
    bills: billRows.map((b) => ({
      id: b.id,
      t: b.title,
      a: Number(b.amount),
      d: Number(b.created_at),
      type: b.bill_type,
      by: b.created_by_name || '',
      sh: shareMap.get(b.id) || [],
      paidShares: sharePaidMap.get(b.id) || {},
      turn: b.turn_member_name || undefined,
      next: b.next_member_name || undefined,
      paid: b.paid_by ? { by: b.paid_by, t: Number(b.paid_at) } : null,
      last: b.last_by ? { by: b.last_by, t: Number(b.last_at) } : null,
    })),
    billPayments: paymentRows.map((p) => ({
      id: p.id,
      billId: p.bill_id || null,
      cycleNo: Number(p.cycle_no || 0),
      t: p.title,
      a: Number(p.amount),
      type: p.bill_type,
      by: p.paid_by,
      who: parseJson(p.who_json, []),
      ts: Number(p.paid_at),
    })),
    chores: choreRows.map((c) => {
      const cms = (choreMemberMap.get(c.id) || []).slice().sort((a, b) => Number(a.sequence_order || 0) - Number(b.sequence_order || 0));
      const part = {};
      for (const cm of cms) {
        if (cm.completed_at != null) part[cm.member_name] = Number(cm.completed_at);
      }
      return {
        id: c.id,
        n: c.name,
        type: c.chore_type,
        createdByMemberId: c.created_by_member_id,
        createdByName: c.created_by_name || '',
        sh: cms.map((cm) => cm.member_name),
        done: Object.fromEntries(cms.filter((cm) => cm.completed_at != null).map((cm) => [cm.member_name, Number(cm.completed_at)])),
        turn: c.turn_member_name || undefined,
        next: c.next_member_name || undefined,
        part,
        last: parseJson(c.last_json, null),
      };
    }),
    choreHistory: choreHistoryRows.map((h) => ({
      id: h.id,
      c: h.chore_name,
      type: h.chore_type,
      who: parseJson(h.who_json, []),
      t: Number(h.completed_at),
    })),
    rules: ruleRows.map((ru) => ({
      id: ru.id,
      title: ru.rule_title || String(ru.rule_text).slice(0, 80),
      details: ru.rule_text,
      text: ru.rule_text,
    })),
    mealDay,
    notifications: noteRows.map((n) => n.message),
  };
}
