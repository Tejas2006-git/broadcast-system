const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { getDisplayPlaybackPayload } = require('../utils/playlistHelper');

// GET /api/displays - Get all displays
router.get('/', authenticateToken, async (req, res) => {
  try {
    const [displays] = await db.execute(`
      SELECT d.*, m.original_name as current_content_name, m.file_type as current_content_type
      FROM displays d
      LEFT JOIN media m ON d.current_content_id = m.id
      ORDER BY d.display_id ASC
    `);
    res.json({ success: true, data: displays });
  } catch (error) {
    console.error('Get displays error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch displays' });
  }
});

// GET /api/displays/stats - Get display statistics
router.get('/stats', authenticateToken, async (req, res) => {
  try {
    const [totalResult] = await db.execute('SELECT COUNT(*) as total FROM displays');
    const [onlineResult] = await db.execute("SELECT COUNT(*) as online FROM displays WHERE status = 'online'");
    const [offlineResult] = await db.execute("SELECT COUNT(*) as offline FROM displays WHERE status = 'offline'");
    const [activeResult] = await db.execute("SELECT COUNT(*) as active FROM displays WHERE is_active = TRUE");
    const [mediaResult] = await db.execute('SELECT COUNT(*) as total FROM media');
    const [broadcastResult] = await db.execute("SELECT COUNT(*) as active FROM broadcasts WHERE status = 'active'");

    res.json({
      success: true,
      data: {
        totalDisplays: totalResult[0].total,
        onlineDisplays: onlineResult[0].online,
        offlineDisplays: offlineResult[0].offline,
        activeDisplays: activeResult[0].active,
        totalMedia: mediaResult[0].total,
        activeBroadcasts: broadcastResult[0].active
      }
    });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch stats' });
  }
});

// GET /api/displays/:id - Get single display
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT d.*, m.original_name as current_content_name, m.file_type as current_content_type, m.file_path as current_content_path
      FROM displays d
      LEFT JOIN media m ON d.current_content_id = m.id
      WHERE d.id = ? OR d.display_id = ?
    `, [req.params.id, req.params.id]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Display not found' });
    }
    res.json({ success: true, data: rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch display' });
  }
});

// GET /api/displays/player/:displayId - Get display + ordered playlist for player (no auth required)
router.get('/player/:displayId', async (req, res) => {
  try {
    const result = await getDisplayPlaybackPayload(db, req.params.displayId);
    if (!result) {
      return res.status(404).json({ success: false, message: 'Display not found' });
    }
    const { display, playback } = result;
    res.json({
      success: true,
      data: {
        ...display,
        loopPlaylist: playback.loopPlaylist,
        imageDuration: playback.imageDuration,
        playlist: playback.playlist
      }
    });
  } catch (error) {
    console.error('Fetch player display error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch display info' });
  }
});

// POST /api/displays - Create new display
router.post('/', authenticateToken, async (req, res) => {
  const { display_id, name, location, description } = req.body;

  if (!display_id || !name) {
    return res.status(400).json({ success: false, message: 'Display ID and name are required' });
  }

  try {
    const [result] = await db.execute(
      'INSERT INTO displays (display_id, name, location, description) VALUES (?, ?, ?, ?)',
      [display_id.toUpperCase(), name, location || '', description || '']
    );
    const [newDisplay] = await db.execute('SELECT * FROM displays WHERE id = ?', [result.insertId]);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.status(201).json({ success: true, message: 'Display added successfully', data: newDisplay[0] });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ success: false, message: 'Display ID already exists' });
    }
    res.status(500).json({ success: false, message: 'Failed to create display' });
  }
});

// PUT /api/displays/:id - Update display
router.put('/:id', authenticateToken, async (req, res) => {
  const { name, location, description, is_active } = req.body;

  try {
    await db.execute(
      'UPDATE displays SET name = ?, location = ?, description = ?, is_active = ? WHERE id = ?',
      [
        name,
        location !== undefined ? location : '',
        description !== undefined ? description : '',
        is_active !== undefined ? is_active : true,
        req.params.id
      ]
    );
    const [updated] = await db.execute('SELECT * FROM displays WHERE id = ?', [req.params.id]);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.json({ success: true, message: 'Display updated successfully', data: updated[0] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update display' });
  }
});

// DELETE /api/displays/:id - Delete display
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    await db.execute('DELETE FROM displays WHERE id = ?', [req.params.id]);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.json({ success: true, message: 'Display deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to delete display' });
  }
});

// PATCH /api/displays/:id/status - Update display status (online/offline)
router.patch('/:id/status', async (req, res) => {
  const { status, displayId } = req.body;
  try {
    const idField = displayId ? 'display_id' : 'id';
    const idValue = displayId || req.params.id;
    await db.execute(
      `UPDATE displays SET status = ?, last_active = NOW() WHERE ${idField} = ?`,
      [status, idValue]
    );
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('display-status-change', {
        displayId: idValue,
        status
      });
      io.to('admin-room').emit('stats-update-needed');
    }
    res.json({ success: true, message: 'Status updated' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update status' });
  }
});

module.exports = router;
