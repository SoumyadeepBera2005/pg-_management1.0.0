import { Router } from 'express';
import pool from '../config/db.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { hydrateRoom } from '../utils/roomState.js';

const router = Router();

router.get('/rooms/current', requireAuth, async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    const state = await hydrateRoom(conn, req.auth.roomId);
    if (!state) return res.status(404).json({ error: 'Room not found' });
    return res.json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.get('/rooms/reverse-geocode', requireAuth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
  }
  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1&extratags=1&namedetails=1&accept-language=en`;
    const photonUrl = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&lang=en`;
    const [nomRes, photonRes] = await Promise.allSettled([
      fetch(nomUrl, { headers: { 'User-Agent': 'UpKeepApp/1.0 (pg-management)' } }),
      fetch(photonUrl, { headers: { 'User-Agent': 'UpKeepApp/1.0 (pg-management)' } }),
    ]);
    const data = nomRes.status === 'fulfilled' && nomRes.value.ok ? await nomRes.value.json() : null;
    const photonData = photonRes.status === 'fulfilled' && photonRes.value.ok ? await photonRes.value.json() : null;
    const pProps = photonData?.features?.[0]?.properties || {};
    if (!data && !photonData) {
      return res.status(502).json({ error: 'OpenStreetMap lookup failed.' });
    }
    const addr = data?.address || {};
    const extra = data?.extratags || {};
    const road = addr.house_number && addr.road
      ? `${addr.house_number} ${addr.road}`
      : (addr.road || addr.pedestrian || addr.footway || addr.path || addr.residential || pProps.street || '');
    const placeName = (data?.name && data.name !== road && data.name !== addr.town && data.name !== addr.city) ? data.name : (pProps.name && pProps.name !== road ? pProps.name : '');
    const para = addr.neighbourhood || addr.quarter || addr.hamlet || addr.locality || addr.suburb || pProps.district || pProps.locality || '';
    const wardRaw = extra['addr:ward'] || addr.city_block || '';
    const ward = wardRaw && !/ward/i.test(wardRaw) ? `Ward ${wardRaw}` : wardRaw;
    const town = addr.village || addr.town || addr.city || pProps.city || pProps.town || '';
    const district = addr.state_district || addr.county || pProps.county || '';
    const state = addr.state || pProps.state || '';
    const postcode = addr.postcode || pProps.postcode || '';
    const country = addr.country || pProps.country || '';
    const rawParts = [placeName, road, para, ward, town, district, state, postcode, country]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    const uniqueParts = [];
    for (const part of rawParts) {
      if (!uniqueParts.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
        uniqueParts.push(part);
      }
    }
    const formatted = uniqueParts.length >= 2 ? uniqueParts.join(', ') : (data?.display_name || '');
    return res.json({ address: formatted, displayName: data?.display_name || '', postcode });
  } catch {
    return res.status(502).json({ error: 'Could not reach OpenStreetMap.' });
  }
});

router.patch('/rooms/current/address', requireAuth, async (req, res, next) => {
  const address = String(req.body?.address ?? '').trim();
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.query('UPDATE rooms SET address = ? WHERE id = ?', [address, req.auth.roomId]);
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json(state);
  } catch (err) {
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.put('/rooms/current/owner', requireAuth, async (req, res, next) => {
  const owner = {
    name: String(req.body?.name ?? '').trim().slice(0, 120),
    phone: String(req.body?.phone ?? '').trim().slice(0, 15),
    whatsapp: String(req.body?.whatsapp ?? '').trim().slice(0, 15),
    email: String(req.body?.email ?? '').trim().slice(0, 160),
    address: String(req.body?.address ?? '').trim(),
  };
  if (!owner.name || !owner.phone || !owner.whatsapp) {
    return res.status(400).json({ error: 'Owner name, contact number, and WhatsApp number are required.' });
  }
  if (!/^\d{10}$/.test(owner.phone) || !/^\d{10}$/.test(owner.whatsapp)) {
    return res.status(400).json({ error: 'Contact and WhatsApp numbers must be 10 digits.' });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const isEdit = req.body?.mode === 'edit';
    const [result] = await conn.query(
      `UPDATE rooms SET owner_name = ?, owner_contact = ?, owner_whatsapp = ?, owner_email = ?, owner_address = ?
       WHERE id = ? ${isEdit ? '' : "AND owner_name = ''"}`,
      [owner.name, owner.phone, owner.whatsapp, owner.email, owner.address, req.auth.roomId]
    );
    if (!isEdit && !result.affectedRows) {
      await conn.rollback();
      const state = await hydrateRoom(conn, req.auth.roomId);
      return res.status(409).json({ error: 'Owner details have already been added.', state });
    }
    await conn.commit();
    const state = await hydrateRoom(conn, req.auth.roomId);
    return res.json({ state });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    return next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.put('/schedule', requireAuth, requireAdmin, async (req, res, next) => {
  const seq = Array.isArray(req.body?.seq) ? req.body.seq : [];
  const currentIndex = Math.max(0, Number(req.body?.currentIndex || 0));

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    for (let i = 0; i < seq.length; i += 1) {
      await conn.query(
        'UPDATE members SET schedule_order = ? WHERE room_id = ? AND name = ?',
        [i, req.auth.roomId, seq[i]]
      );
    }
    const safeIdx = seq.length ? currentIndex % seq.length : 0;
    await conn.query('UPDATE rooms SET schedule_index = ? WHERE id = ?', [safeIdx, req.auth.roomId]);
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
