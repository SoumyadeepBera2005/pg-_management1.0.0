import pool from '../config/db.js';
import { hashToken } from '../utils/token.js';

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const tokenHash = hashToken(token);
    const sql = `SELECT s.room_id, s.member_id, m.name AS member_name,
                        r.admin_member_id, r.room_type
                 FROM sessions s
                 JOIN members m ON m.id = s.member_id
                 JOIN rooms r ON r.id = s.room_id
                 WHERE s.token_hash = ? AND s.expires_at > NOW()
                 LIMIT 1`;
    let rows;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        [rows] = await pool.query(sql, [tokenHash]);
        break;
      } catch (err) {
        const transient = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT'].includes(err.code);
        if (!transient || attempt === 2) throw err;
        await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Session expired or invalid' });
    }

    const row = rows[0];
    req.auth = {
      tokenHash,
      roomId: row.room_id,
      memberId: row.member_id,
      memberName: row.member_name,
      roomType: row.room_type,
      isAdmin: row.admin_member_id === row.member_id,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireAdmin(req, res, next) {
  if (!req.auth?.isAdmin) {
    return res.status(403).json({ error: 'Only the Admin can do this' });
  }
  return next();
}
