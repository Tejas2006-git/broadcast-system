const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');

// GET /api/broadcasts - Get all broadcasts
router.get('/', authenticateToken, async (req, res) => {
  try {
    const [broadcasts] = await db.execute(`
      SELECT b.*,
        GROUP_CONCAT(DISTINCT d.name ORDER BY d.name SEPARATOR ', ') as display_names,
        GROUP_CONCAT(DISTINCT d.display_id ORDER BY d.display_id SEPARATOR ', ') as display_ids,
        COALESCE(GROUP_CONCAT(DISTINCT m.original_name SEPARATOR ', '), '—') as media_name,
        COALESCE(GROUP_CONCAT(DISTINCT m.file_type SEPARATOR ', '), '—') as media_type
      FROM broadcasts b
      LEFT JOIN broadcast_displays bd ON b.id = bd.broadcast_id
      LEFT JOIN displays d ON bd.display_id = d.id
      LEFT JOIN media m ON bd.media_id = m.id
      GROUP BY b.id
      ORDER BY b.created_at DESC
    `);
    res.json({ success: true, data: broadcasts });
  } catch (error) {
    console.error('Get broadcasts error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch broadcasts' });
  }
});

// GET /api/broadcasts/:id - Get single broadcast with details
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const [broadcasts] = await db.execute(
      'SELECT * FROM broadcasts WHERE id = ?', [req.params.id]
    );
    if (broadcasts.length === 0) {
      return res.status(404).json({ success: false, message: 'Broadcast not found' });
    }

    const [assignments] = await db.execute(`
      SELECT bd.*, d.name as display_name, d.display_id, m.original_name as media_name, m.file_path, m.file_type
      FROM broadcast_displays bd
      JOIN displays d ON bd.display_id = d.id
      JOIN media m ON bd.media_id = m.id
      WHERE bd.broadcast_id = ?
    `, [req.params.id]);

    res.json({
      success: true,
      data: { ...broadcasts[0], assignments }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch broadcast' });
  }
});

// POST /api/broadcasts - Create broadcast (the core feature)
router.post('/', authenticateToken, async (req, res) => {
  const {
    title,
    broadcast_type,
    start_time,
    end_time,
    duration,
    priority,
    notes,
    // For group broadcast: { mediaId, displayIds: [1,2,3] }
    // For individual broadcast: { assignments: [{displayId, mediaId}] }
    mediaId,
    displayIds,
    assignments
  } = req.body;

  if (!title) {
    return res.status(400).json({ success: false, message: 'Broadcast title is required' });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const broadcastUUID = `BC-${uuidv4().split('-')[0].toUpperCase()}`;

    // Determine status based on start time
    let status = 'active';
    if (start_time && new Date(start_time) > new Date()) {
      status = 'scheduled';
    }

    // Build assignment list
    let assignmentList = [];
    const targetMediaId = mediaId || req.body.media_id;
    const targetDisplayIds = displayIds || req.body.display_ids;
    const targetAssignments = assignments || req.body.assignments;

    if (broadcast_type === 'group') {
      if (!targetMediaId || !targetDisplayIds || targetDisplayIds.length === 0) {
        await connection.rollback();
        return res.status(400).json({ success: false, message: 'Media and displays are required for group broadcast' });
      }
      assignmentList = targetDisplayIds.map(displayId => ({ displayId, mediaId: targetMediaId }));
    } else if (broadcast_type === 'individual') {
      if (!targetAssignments || targetAssignments.length === 0) {
        await connection.rollback();
        return res.status(400).json({ success: false, message: 'Assignments are required for individual broadcast' });
      }
      assignmentList = targetAssignments;
    } else {
      await connection.rollback();
      return res.status(400).json({ success: false, message: 'Invalid broadcast type' });
    }

    // Insert broadcast
    const [broadcastResult] = await connection.execute(
      `INSERT INTO broadcasts (broadcast_id, title, broadcast_type, status, start_time, end_time, duration, priority, notes, display_count, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [broadcastUUID, title, broadcast_type, status, start_time || new Date(), end_time || null,
       duration || null, priority || 'normal', notes || '', assignmentList.length, req.user.id]
    );

    const newBroadcastId = broadcastResult.insertId;

    // Insert display assignments and update display current content
    for (const assignment of assignmentList) {
      const { displayId, mediaId: assignedMediaId } = assignment;

      // Look up the numeric display id
      let displayDbId = displayId;
      if (typeof displayId === 'string' && isNaN(displayId)) {
        const [dispRows] = await connection.execute('SELECT id FROM displays WHERE display_id = ?', [displayId]);
        if (dispRows.length === 0) continue;
        displayDbId = dispRows[0].id;
      }

      await connection.execute(
        'INSERT INTO broadcast_displays (broadcast_id, display_id, media_id, status) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE media_id = ?, status = ?',
        [newBroadcastId, displayDbId, assignedMediaId, 'playing', assignedMediaId, 'playing']
      );

      // Update display's current content if broadcast is active
      if (status === 'active') {
        await connection.execute(
          'UPDATE displays SET current_content_id = ?, current_broadcast_id = ?, last_active = NOW() WHERE id = ?',
          [assignedMediaId, newBroadcastId, displayDbId]
        );
      }
    }

    await connection.commit();

    // Fetch complete broadcast details
    const [created] = await db.execute('SELECT * FROM broadcasts WHERE id = ?', [newBroadcastId]);
    const [dispAssignments] = await db.execute(`
      SELECT bd.*, d.name as display_name, d.display_id as display_code, 
             m.original_name as media_name, m.file_path, m.file_type, m.mime_type
      FROM broadcast_displays bd
      JOIN displays d ON bd.display_id = d.id
      JOIN media m ON bd.media_id = m.id
      WHERE bd.broadcast_id = ?
    `, [newBroadcastId]);

    res.status(201).json({
      success: true,
      message: 'Broadcast started successfully',
      data: {
        broadcast: created[0],
        assignments: dispAssignments,
        broadcastId: broadcastUUID,
        displayCount: assignmentList.length,
        status
      }
    });

    // Real-time notification to displays & admin via Socket.IO
    try {
      const io = req.app.get('io');
      if (io && status === 'active') {
        dispAssignments.forEach(a => {
          io.to(`display-${a.display_code}`).emit('content-update', {
            displayId: a.display_code,
            broadcastId: broadcastUUID,
            mediaId: a.media_id,
            mediaName: a.media_name,
            fileType: a.file_type,
            filePath: a.file_path,
            mimeType: a.mime_type,
            broadcastType: broadcast_type
          });
        });
        io.to('admin-room').emit('display-status-change', { broadcastId: broadcastUUID });
        io.to('admin-room').emit('stats-update-needed');
      }
    } catch (socketErr) {
      console.error('Socket emit error in create broadcast:', socketErr);
    }

  } catch (error) {
    await connection.rollback();
    console.error('Create broadcast error:', error);
    res.status(500).json({ success: false, message: 'Failed to create broadcast: ' + error.message });
  } finally {
    connection.release();
  }
});

// PUT or POST /api/broadcasts/:id/stop - Stop a broadcast
const handleStopBroadcast = async (req, res) => {
  try {
    // Get affected displays before clearing
    const [affectedDisplays] = await db.execute(`
      SELECT d.display_id FROM broadcast_displays bd
      JOIN displays d ON bd.display_id = d.id
      WHERE bd.broadcast_id = ?
    `, [req.params.id]);

    await db.execute(
      "UPDATE broadcasts SET status = 'stopped', end_time = NOW() WHERE id = ?",
      [req.params.id]
    );

    // Clear content from displays
    await db.execute(
      `UPDATE displays SET current_content_id = NULL, current_broadcast_id = NULL
       WHERE current_broadcast_id = ?`,
      [req.params.id]
    );

    // Notify displays and admin in real-time
    const io = req.app.get('io');
    if (io) {
      affectedDisplays.forEach(row => {
        io.to(`display-${row.display_id}`).emit('content-update', {
          displayId: row.display_id,
          mediaId: null,
          action: 'stop'
        });
      });
      io.to('admin-room').emit('display-status-change', {});
      io.to('admin-room').emit('stats-update-needed');
    }

    res.json({ success: true, message: 'Broadcast stopped successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to stop broadcast' });
  }
};
router.put('/:id/stop', authenticateToken, handleStopBroadcast);
router.post('/:id/stop', authenticateToken, handleStopBroadcast);

// DELETE /api/broadcasts/:id - Delete broadcast
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    await db.execute('DELETE FROM broadcasts WHERE id = ?', [req.params.id]);
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('stats-update-needed');
    }
    res.json({ success: true, message: 'Broadcast deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to delete broadcast' });
  }
});

module.exports = router;
