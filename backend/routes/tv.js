const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { getLanAddresses, getPrimaryLanIp, resolveFrontendBaseUrl } = require('../utils/network');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generatePairingCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return code;
}

function generateSixDigitNumericCode() {
  return String(crypto.randomInt(100000, 1000000));
}

async function claimPairingRecord(connection, code, customName, customLocation, io) {
  const [rows] = await connection.execute(
    'SELECT * FROM tv_pairing_codes WHERE code = ? FOR UPDATE',
    [code]
  );

  if (rows.length === 0) {
    return { status: 404, body: { success: false, message: 'Invalid pairing code. Please check the 6-digit code and try again.' } };
  }

  const pairing = rows[0];

  if (pairing.status === 'paired' && pairing.display_id) {
    const [existingDisp] = await connection.execute(
      'SELECT * FROM displays WHERE display_id = ?',
      [pairing.display_id]
    );
    if (existingDisp.length > 0) {
      return {
        status: 200,
        alreadyPaired: true,
        display: existingDisp[0],
        body: { success: true, message: 'TV already paired', data: existingDisp[0] }
      };
    }
    return { status: 400, body: { success: false, message: 'This pairing code has already been used.' } };
  }

  if (pairing.status !== 'pending' || new Date(pairing.expires_at) <= new Date()) {
    await connection.execute("UPDATE tv_pairing_codes SET status = 'expired' WHERE id = ?", [pairing.id]);
    return { status: 400, body: { success: false, message: 'Pairing code has expired. Refresh the TV screen or generate a new code.' } };
  }

  const displayId = await generateUniqueDisplayId(connection, code);
  const finalName = customName || pairing.tv_name || `Smart TV ${displayId}`;
  const finalLocation = customLocation || pairing.location || 'Campus Display';

  await connection.execute(
    `INSERT INTO displays (display_id, name, location, description, status, is_active, connected_at, last_active)
     VALUES (?, ?, ?, ?, 'online', TRUE, NOW(), NOW())`,
    [displayId, finalName, finalLocation, `Connected via TV Pairing (${code})`]
  );

  await connection.execute(
    `UPDATE tv_pairing_codes SET status = 'paired', display_id = ?, tv_name = COALESCE(tv_name, ?), location = COALESCE(location, ?), paired_at = NOW() WHERE id = ?`,
    [displayId, finalName, finalLocation, pairing.id]
  );

  const [createdRows] = await connection.execute(
    'SELECT * FROM displays WHERE display_id = ?',
    [displayId]
  );

  const newDisplay = createdRows[0];

  if (io) {
    io.to(`pair-${code}`).emit('pair-completed', { code, display: newDisplay });
    io.to('admin-room').emit('tv-paired', { code, display: newDisplay });
    io.to('admin-room').emit('display-status-change', { displayId: newDisplay.display_id, status: 'online' });
    io.to('admin-room').emit('stats-update-needed');
  }

  return {
    status: 201,
    display: newDisplay,
    body: {
      success: true,
      message: 'TV paired and registered successfully',
      data: newDisplay
    }
  };
}

async function generateUniqueDisplayId(connection, pairingCode) {
  const [rows] = await connection.execute(
    "SELECT display_id FROM displays WHERE display_id LIKE 'TV%'"
  );
  const existing = new Set(rows.map((r) => r.display_id));
  for (let num = 1; num <= 999; num++) {
    const candidate = `TV${String(num).padStart(2, '0')}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }
  return `TV-${pairingCode}`;
}

// GET /api/tv/network-info - Return reachable LAN IPv4 & TV Receiver base URL (Admin)
router.get('/network-info', authenticateToken, (req, res) => {
  const lanIp = getPrimaryLanIp();
  const lanIps = getLanAddresses();
  const frontendBaseUrl = resolveFrontendBaseUrl(req);
  const backendPort = Number(process.env.PORT) || 5000;
  res.json({
    success: true,
    data: {
      lanIp,
      lanIps,
      frontendBaseUrl,
      receiverBaseUrl: `${frontendBaseUrl}/tv`,
      backendLanUrl: lanIp ? `http://${lanIp}:${backendPort}` : `http://localhost:${backendPort}`
    }
  });
});

// POST /api/tv/pair/generate - Generate a unique 6-character pairing code (Admin)
router.post('/pair/generate', authenticateToken, async (req, res) => {
  const { tvName, location, customHost } = req.body || {};

  try {
    let code = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = generatePairingCode(6);
      const [exists] = await db.execute(
        'SELECT id FROM tv_pairing_codes WHERE code = ?',
        [candidate]
      );
      if (exists.length === 0) {
        code = candidate;
        break;
      }
    }

    if (!code) {
      return res.status(500).json({ success: false, message: 'Failed to generate unique pairing code' });
    }

    await db.execute(
      `INSERT INTO tv_pairing_codes (code, tv_name, location, status, expires_at)
       VALUES (?, ?, ?, 'pending', DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
      [code, tvName ? tvName.trim() : null, location ? location.trim() : null]
    );

    const [rows] = await db.execute('SELECT * FROM tv_pairing_codes WHERE code = ?', [code]);
    const lanIp = getPrimaryLanIp();
    const lanIps = getLanAddresses();
    const frontendPort = process.env.FRONTEND_PORT || '5173';

    let frontendBaseUrl = resolveFrontendBaseUrl(req);
    if (customHost && typeof customHost === 'string' && customHost.trim()) {
      const cleanHost = customHost.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
      if (cleanHost && !cleanHost.startsWith('localhost') && !cleanHost.startsWith('127.0.0.1')) {
        frontendBaseUrl = cleanHost.includes(':') ? `http://${cleanHost}` : `http://${cleanHost}:${frontendPort}`;
      }
    }

    const receiverBaseUrl = `${frontendBaseUrl}/tv`;
    const receiverUrl = `${receiverBaseUrl}?code=${code}`;

    res.status(201).json({
      success: true,
      message: 'Pairing code generated',
      data: {
        ...rows[0],
        lanIp,
        lanIps,
        receiverBaseUrl,
        receiverUrl
      }
    });
  } catch (error) {
    console.error('Generate pairing code error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate pairing code' });
  }
});

// GET /api/tv/pair/:code/status - Check pairing status (Admin)
router.get('/pair/:code/status', authenticateToken, async (req, res) => {
  const code = (req.params.code || '').trim().toUpperCase();
  try {
    const [rows] = await db.execute('SELECT * FROM tv_pairing_codes WHERE code = ?', [code]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pairing code not found' });
    }
    const record = rows[0];
    let display = null;
    if (record.display_id) {
      const [dispRows] = await db.execute('SELECT * FROM displays WHERE display_id = ?', [record.display_id]);
      if (dispRows.length > 0) display = dispRows[0];
    }
    res.json({ success: true, data: { ...record, display } });
  } catch (error) {
    console.error('Pairing status error:', error);
    res.status(500).json({ success: false, message: 'Failed to check pairing status' });
  }
});

// POST /api/tv/player/init - TV Player opens /tv-player and requests a unique 6-digit pairing code (Public)
router.post('/player/init', async (req, res) => {
  try {
    let code = '';
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = generateSixDigitNumericCode();
      const [exists] = await db.execute(
        'SELECT id FROM tv_pairing_codes WHERE code = ?',
        [candidate]
      );
      if (exists.length === 0) {
        code = candidate;
        break;
      }
    }

    if (!code) {
      return res.status(500).json({ success: false, message: 'Failed to generate unique 6-digit pairing code' });
    }

    await db.execute(
      `INSERT INTO tv_pairing_codes (code, source, status, expires_at)
       VALUES (?, 'tv', 'pending', DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
      [code]
    );

    const [rows] = await db.execute('SELECT * FROM tv_pairing_codes WHERE code = ?', [code]);
    res.status(201).json({
      success: true,
      message: 'TV pairing session initialized',
      data: rows[0]
    });
  } catch (error) {
    console.error('TV player init error:', error);
    res.status(500).json({ success: false, message: 'Failed to initialize TV pairing code' });
  }
});

// GET /api/tv/player/pair-status/:code - TV Player polls pairing status (Public)
router.get('/player/pair-status/:code', async (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ success: false, message: 'Pairing code is required' });
  }

  try {
    const [rows] = await db.execute('SELECT * FROM tv_pairing_codes WHERE code = ?', [code]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pairing code not found' });
    }

    const record = rows[0];
    if (record.status === 'paired' && record.display_id) {
      const [dispRows] = await db.execute('SELECT * FROM displays WHERE display_id = ?', [record.display_id]);
      return res.json({
        success: true,
        data: {
          ...record,
          paired: true,
          display: dispRows[0] || null
        }
      });
    }

    if (record.status === 'pending' && new Date(record.expires_at) <= new Date()) {
      await db.execute("UPDATE tv_pairing_codes SET status = 'expired' WHERE id = ?", [record.id]);
      return res.json({
        success: true,
        data: { ...record, status: 'expired', paired: false, display: null }
      });
    }

    return res.json({
      success: true,
      data: { ...record, paired: false, display: null }
    });
  } catch (error) {
    console.error('TV player pair status error:', error);
    res.status(500).json({ success: false, message: 'Failed to check TV pairing status' });
  }
});

// POST /api/tv/pair/claim - Admin enters the 6-digit code displayed on TV to register it (Admin)
router.post('/pair/claim', authenticateToken, async (req, res) => {
  const rawCode = req.body?.code || '';
  const code = String(rawCode).trim().toUpperCase();
  const customName = req.body?.tvName ? String(req.body.tvName).trim() : '';
  const customLocation = req.body?.location ? String(req.body.location).trim() : '';

  if (!code || code.length < 4) {
    return res.status(400).json({ success: false, message: 'Please enter the 6-digit pairing code shown on the TV' });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const outcome = await claimPairingRecord(connection, code, customName, customLocation, req.app.get('io'));
    if (outcome.status >= 400) {
      if (outcome.status === 400) await connection.commit();
      else await connection.rollback();
      return res.status(outcome.status).json(outcome.body);
    }
    await connection.commit();
    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    await connection.rollback();
    console.error('Admin claim pairing error:', error);
    res.status(500).json({ success: false, message: 'Failed to pair TV: ' + error.message });
  } finally {
    connection.release();
  }
});

// POST /api/tv/pair/confirm - TV Receiver submits pairing code to register itself (Public)
router.post('/pair/confirm', async (req, res) => {
  const rawCode = req.body?.code || '';
  const code = String(rawCode).trim().toUpperCase();
  const customName = req.body?.tvName ? String(req.body.tvName).trim() : '';
  const customLocation = req.body?.location ? String(req.body.location).trim() : '';

  if (!code || code.length < 4) {
    return res.status(400).json({ success: false, message: 'Please enter a valid pairing code' });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const outcome = await claimPairingRecord(connection, code, customName, customLocation, req.app.get('io'));
    if (outcome.status >= 400) {
      if (outcome.status === 400) await connection.commit();
      else await connection.rollback();
      return res.status(outcome.status).json(outcome.body);
    }
    await connection.commit();
    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    await connection.rollback();
    console.error('Confirm pairing error:', error);
    res.status(500).json({ success: false, message: 'Failed to pair TV: ' + error.message });
  } finally {
    connection.release();
  }
});

// GET /api/tv/connected - List all registered TVs/displays with connection metadata (Admin)
router.get('/connected', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT d.*, m.original_name AS current_content_name, m.file_type AS current_content_type
      FROM displays d
      LEFT JOIN media m ON d.current_content_id = m.id
      ORDER BY CASE WHEN d.status = 'online' THEN 0 ELSE 1 END,
               CASE WHEN d.display_id LIKE 'TV%' THEN 0 ELSE 1 END,
               d.id DESC
    `);
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('List connected TVs error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch connected TVs' });
  }
});

// POST /api/tv/:id/disconnect - Disconnect a TV (Admin)
router.post('/:id/disconnect', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute(
      'SELECT * FROM displays WHERE id = ? OR display_id = ?',
      [req.params.id, req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'TV not found' });
    }
    const tv = rows[0];

    await db.execute(
      "UPDATE displays SET status = 'offline', is_active = FALSE WHERE id = ?",
      [tv.id]
    );

    const io = req.app.get('io');
    if (io) {
      io.to(`display-${tv.display_id}`).emit('tv-disconnected', {
        displayId: tv.display_id,
        message: 'Disconnected by administrator'
      });
      io.to('admin-room').emit('display-status-change', {
        displayId: tv.display_id,
        status: 'offline'
      });
      io.to('admin-room').emit('stats-update-needed');
    }

    const [updated] = await db.execute('SELECT * FROM displays WHERE id = ?', [tv.id]);
    res.json({ success: true, message: `${tv.name} disconnected`, data: updated[0] });
  } catch (error) {
    console.error('Disconnect TV error:', error);
    res.status(500).json({ success: false, message: 'Failed to disconnect TV' });
  }
});

// POST /api/tv/:id/reconnect - Re-enable and signal a TV to reconnect (Admin)
router.post('/:id/reconnect', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute(
      'SELECT * FROM displays WHERE id = ? OR display_id = ?',
      [req.params.id, req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'TV not found' });
    }
    const tv = rows[0];

    await db.execute(
      'UPDATE displays SET is_active = TRUE, connected_at = COALESCE(connected_at, NOW()) WHERE id = ?',
      [tv.id]
    );

    const io = req.app.get('io');
    if (io) {
      io.to(`display-${tv.display_id}`).emit('tv-reconnect', {
        displayId: tv.display_id
      });
      io.to('admin-room').emit('display-status-change', {
        displayId: tv.display_id
      });
      io.to('admin-room').emit('stats-update-needed');
    }

    const [updated] = await db.execute('SELECT * FROM displays WHERE id = ?', [tv.id]);
    res.json({ success: true, message: `Reconnect signal sent to ${tv.name}`, data: updated[0] });
  } catch (error) {
    console.error('Reconnect TV error:', error);
    res.status(500).json({ success: false, message: 'Failed to reconnect TV' });
  }
});

module.exports = router;
