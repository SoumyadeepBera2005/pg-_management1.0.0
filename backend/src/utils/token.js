import crypto from 'node:crypto';

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function generateUniqueRoomToken(conn) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    let token = '';
    for (let i = 0; i < 8; i += 1) {
      token += CHARS[crypto.randomInt(0, CHARS.length)];
    }
    const [rows] = await conn.query('SELECT id FROM rooms WHERE token = ? LIMIT 1', [token]);
    if (rows.length === 0) return token;
  }
  throw new Error('Failed to generate unique room token');
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}
