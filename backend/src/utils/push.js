import * as webpush from 'web-push';

const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';

if (PUBLIC_KEY && PRIVATE_KEY) {
  webpush.setVapidDetails('mailto:upkeep@example.com', PUBLIC_KEY, PRIVATE_KEY);
}

export function getVapidPublicKey() {
  return PUBLIC_KEY;
}

async function deliverToSubscriptions(conn, rows, payload) {
  if (!PUBLIC_KEY || !PRIVATE_KEY || !rows.length) return;
  const body = JSON.stringify(payload);

  await Promise.allSettled(
    rows.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          body
        );
      } catch (err) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await conn.query('DELETE FROM push_subscriptions WHERE id = ?', [sub.id]).catch(() => {});
        }
      }
    })
  );
}

export async function sendPushToRoom(conn, roomId, payload) {
  const [rows] = await conn.query(
    'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE room_id = ?',
    [roomId]
  );
  await deliverToSubscriptions(conn, rows, payload);
}

export async function sendPushToMember(conn, roomId, memberName, payload) {
  if (!memberName) return;
  const [rows] = await conn.query(
    `SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
     FROM push_subscriptions ps
     JOIN members m ON m.id = ps.member_id
     WHERE ps.room_id = ? AND LOWER(m.name) = LOWER(?)`,
    [roomId, memberName]
  );
  await deliverToSubscriptions(conn, rows, payload);
}
