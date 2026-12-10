const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { v2: cloudinary } = require('cloudinary');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { getDisplayPlaybackPayload } = require('../utils/playlistHelper');
const {
  UPLOADS_DIR,
  CHUNKS_DIR,
  isS3Configured,
  isCloudinaryConfigured,
  getStorageCapabilities,
  ensureLocalDirs,
  buildS3Key,
  putS3Object,
  createS3Multipart,
  uploadS3Part,
  completeS3Multipart,
  abortS3Multipart,
  getS3SignedReadUrl,
  deleteStoredMediaObject
} = require('../utils/storage');

const ALLOWED_MIME_TYPES = [
  'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp',
  'video/mp4', 'video/webm', 'video/ogg',
  'application/pdf'
];

function isAllowedMime(mimetype) {
  return ALLOWED_MIME_TYPES.includes(String(mimetype || '').toLowerCase());
}

function getFileType(mimetype) {
  const mt = String(mimetype || '').toLowerCase();
  if (mt.startsWith('image/')) return 'image';
  if (mt.startsWith('video/')) return 'video';
  if (mt === 'application/pdf') return 'pdf';
  return 'other';
}

const fileFilter = (req, file, cb) => {
  if (isAllowedMime(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`File type ${file.mimetype} is not allowed`), false);
  }
};

// Direct /upload & /upload-multiple: uses RAM -> S3 when S3 is enabled (<= 50 MB), else local disk
const directUpload = multer({
  storage: isS3Configured()
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (req, file, cb) => {
          ensureLocalDirs();
          cb(null, UPLOADS_DIR);
        },
        filename: (req, file, cb) => {
          const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
          const ext = path.extname(file.originalname);
          cb(null, `media-${uniqueSuffix}${ext}`);
        }
      }),
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 } // Larger files (>50MB up to 500MB) stream via /upload-chunked
});

// Chunk upload middleware: strictly bounded in RAM (max 12 MB per chunk), never writes 500 MB to /app/uploads
const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 }
});

async function persistDirectFile(file) {
  const { originalname, mimetype, size } = file;
  const fileType = getFileType(mimetype);

  let storedFilename = file.filename || `media-${Date.now()}`;
  let storedPath = file.filename ? `/uploads/${file.filename}` : '';
  let insertedId = null;

  if (isS3Configured()) {
    const key = buildS3Key(originalname);
    const buffer = file.buffer || fs.readFileSync(file.path);
    await putS3Object(key, buffer, mimetype);
    storedFilename = `s3:${key}`;
    storedPath = '/api/media/stream/pending';

    if (file.path && fs.existsSync(file.path)) {
      fs.unlink(file.path, () => {});
    }

    const [result] = await db.execute(
      'INSERT INTO media (filename, original_name, file_type, mime_type, file_size, file_path) VALUES (?, ?, ?, ?, ?, ?)',
      [storedFilename, originalname, fileType, mimetype, size, storedPath]
    );
    insertedId = result.insertId;
    const streamPath = `/api/media/stream/${insertedId}`;
    await db.execute('UPDATE media SET file_path = ? WHERE id = ?', [streamPath, insertedId]);
  } else if (isCloudinaryConfigured()) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true
    });
    const resourceType = fileType === 'pdf' ? 'raw' : 'auto';
    const uploadResult = await cloudinary.uploader.upload(file.path, {
      folder: 'broadcast-system',
      resource_type: resourceType,
      use_filename: true
    });
    storedFilename = `cloudinary:${uploadResult.resource_type}:${uploadResult.public_id}`;
    storedPath = uploadResult.secure_url;

    if (file.path && fs.existsSync(file.path)) {
      fs.unlink(file.path, () => {});
    }

    const [result] = await db.execute(
      'INSERT INTO media (filename, original_name, file_type, mime_type, file_size, file_path) VALUES (?, ?, ?, ?, ?, ?)',
      [storedFilename, originalname, fileType, mimetype, size, storedPath]
    );
    insertedId = result.insertId;
  } else {
    const [result] = await db.execute(
      'INSERT INTO media (filename, original_name, file_type, mime_type, file_size, file_path) VALUES (?, ?, ?, ?, ?, ?)',
      [storedFilename, originalname, fileType, mimetype, size, storedPath]
    );
    insertedId = result.insertId;
  }

  const [rows] = await db.execute('SELECT * FROM media WHERE id = ?', [insertedId]);
  return rows[0];
}

async function findMediaUsage(mediaId) {
  const [activeBroadcasts] = await db.execute(
    `SELECT DISTINCT b.id, b.broadcast_id, b.title, b.status, b.broadcast_type
     FROM broadcasts b
     LEFT JOIN broadcast_displays bd ON b.id = bd.broadcast_id
     LEFT JOIN broadcast_playlist_items bpi ON b.id = bpi.broadcast_id
     WHERE b.status IN ('active', 'scheduled')
       AND (bd.media_id = ? OR bpi.media_id = ?)`,
    [mediaId, mediaId]
  );

  const [activeDisplays] = await db.execute(
    `SELECT id, display_id, name, status
     FROM displays
     WHERE current_content_id = ?`,
    [mediaId]
  );

  return {
    inUse: activeBroadcasts.length > 0 || activeDisplays.length > 0,
    activeBroadcasts,
    activeDisplays
  };
}

async function detachMediaFromBroadcastsAndDisplays(mediaId, io) {
  // Find active/scheduled broadcasts referencing this media
  const [affectedBroadcasts] = await db.execute(
    `SELECT DISTINCT b.id
     FROM broadcasts b
     LEFT JOIN broadcast_displays bd ON b.id = bd.broadcast_id
     LEFT JOIN broadcast_playlist_items bpi ON b.id = bpi.broadcast_id
     WHERE b.status IN ('active', 'scheduled')
       AND (bd.media_id = ? OR bpi.media_id = ?)`,
    [mediaId, mediaId]
  );

  // Remove from ordered playlists
  await db.execute('DELETE FROM broadcast_playlist_items WHERE media_id = ?', [mediaId]);

  const affectedDisplayCodes = new Set();

  for (const bc of affectedBroadcasts) {
    const [remainingItems] = await db.execute(
      'SELECT id, media_id FROM broadcast_playlist_items WHERE broadcast_id = ? ORDER BY sort_order ASC, id ASC',
      [bc.id]
    );

    // Renumber remaining sort_order
    for (let i = 0; i < remainingItems.length; i++) {
      await db.execute('UPDATE broadcast_playlist_items SET sort_order = ? WHERE id = ?', [i, remainingItems[i].id]);
    }

    const [dispRows] = await db.execute(
      `SELECT d.id, d.display_id, d.current_content_id, d.current_broadcast_id
       FROM broadcast_displays bd
       JOIN displays d ON bd.display_id = d.id
       WHERE bd.broadcast_id = ?`,
      [bc.id]
    );

    if (remainingItems.length > 0) {
      const fallbackMediaId = remainingItems[0].media_id;
      await db.execute(
        'UPDATE broadcast_displays SET media_id = ? WHERE broadcast_id = ? AND media_id = ?',
        [fallbackMediaId, bc.id, mediaId]
      );
      await db.execute(
        'UPDATE displays SET current_content_id = ? WHERE current_broadcast_id = ? AND current_content_id = ?',
        [fallbackMediaId, bc.id, mediaId]
      );
      dispRows.forEach((d) => affectedDisplayCodes.add(d.display_id));
    } else {
      await db.execute("UPDATE broadcasts SET status = 'stopped', end_time = NOW() WHERE id = ?", [bc.id]);
      await db.execute('DELETE FROM broadcast_displays WHERE broadcast_id = ? AND media_id = ?', [bc.id, mediaId]);
      await db.execute(
        'UPDATE displays SET current_content_id = NULL, current_broadcast_id = NULL WHERE current_broadcast_id = ? AND current_content_id = ?',
        [bc.id, mediaId]
      );
      dispRows.forEach((d) => affectedDisplayCodes.add(d.display_id));
    }
  }

  // Also clear any display directly pointing to this media without active broadcast
  const [orphanDisplays] = await db.execute(
    'SELECT display_id FROM displays WHERE current_content_id = ?',
    [mediaId]
  );
  if (orphanDisplays.length > 0) {
    await db.execute(
      'UPDATE displays SET current_content_id = NULL, current_broadcast_id = NULL WHERE current_content_id = ?',
      [mediaId]
    );
    orphanDisplays.forEach((d) => affectedDisplayCodes.add(d.display_id));
  }

  if (io) {
    for (const displayCode of affectedDisplayCodes) {
      const updated = await getDisplayPlaybackPayload(db, displayCode);
      if (updated?.playback) {
        io.to(`display-${displayCode}`).emit('content-update', updated.playback);
      }
    }
    io.to('admin-room').emit('display-status-change', {});
    io.to('admin-room').emit('stats-update-needed');
  }

  return Array.from(affectedDisplayCodes);
}

// =====================================================
// Specific Static Routes (BEFORE /:id)
// =====================================================

// GET /api/media/storage-info - Expose non-secret storage capability limits to dashboard
router.get('/storage-info', authenticateToken, (req, res) => {
  res.json({ success: true, data: getStorageCapabilities() });
});

// Public endpoint so LED display players stream media from Railway S3 or legacy local disk
router.get('/stream/:id', async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM media WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }
    const row = rows[0];

    if (row.file_type === 'announcement') {
      return res.redirect(302, `/api/media/announcement/${row.id}`);
    }

    if (row.filename && row.filename.startsWith('s3:')) {
      const key = row.filename.slice(3);
      const signedUrl = await getS3SignedReadUrl(key, 21600);
      res.set('Cache-Control', 'private, max-age=300');
      return res.redirect(302, signedUrl);
    }

    if (row.file_path && /^https?:\/\//i.test(row.file_path)) {
      return res.redirect(302, row.file_path);
    }

    if (row.file_path && row.file_path.startsWith('/uploads/')) {
      const diskPath = path.join(UPLOADS_DIR, row.file_path.replace(/^\/uploads\//, ''));
      if (!fs.existsSync(diskPath)) {
        return res.status(404).json({ success: false, message: 'Media file missing from disk' });
      }
      return res.sendFile(diskPath);
    }

    return res.status(404).json({ success: false, message: 'Media source unavailable' });
  } catch (error) {
    console.error('Stream media error:', error);
    res.status(500).json({ success: false, message: 'Failed to stream media file' });
  }
});

// Public endpoint so LED display players fetch DB-stored announcement content without auth
router.get('/announcement/:id', async (req, res) => {
  try {
    const [rows] = await db.execute(
      "SELECT id, original_name, content_data, file_path, uploaded_at FROM media WHERE id = ? AND file_type = 'announcement'",
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Announcement not found' });
    }
    const row = rows[0];
    if (row.content_data) {
      return res.json(JSON.parse(row.content_data));
    }
    if (row.file_path && row.file_path.startsWith('/uploads/')) {
      const diskPath = path.join(UPLOADS_DIR, row.file_path.replace(/^\/uploads\//, ''));
      if (fs.existsSync(diskPath)) {
        return res.json(JSON.parse(fs.readFileSync(diskPath, 'utf8')));
      }
    }
    return res.json({ title: row.original_name, content: '', createdAt: row.uploaded_at });
  } catch (error) {
    console.error('Fetch announcement error:', error);
    res.status(500).json({ success: false, message: 'Failed to load announcement' });
  }
});

// =====================================================
// Chunked / Resumable Large File Upload (up to 500 MB)
// =====================================================

// POST /api/media/upload-chunked/init
router.post('/upload-chunked/init', authenticateToken, async (req, res) => {
  const { originalName, mimeType, fileSize, totalChunks } = req.body || {};

  if (!originalName || !mimeType || !fileSize || !totalChunks) {
    return res.status(400).json({ success: false, message: 'originalName, mimeType, fileSize, and totalChunks are required' });
  }
  if (!isAllowedMime(mimeType)) {
    return res.status(400).json({ success: false, message: `Unsupported file type (${mimeType}). Allowed: JPG, PNG, MP4, WebM, PDF.` });
  }

  const caps = getStorageCapabilities();
  const maxBytes = caps.maxFileSizeMB * 1024 * 1024;
  if (Number(fileSize) > maxBytes) {
    return res.status(413).json({
      success: false,
      message: `File size (${(Number(fileSize) / (1024 * 1024)).toFixed(1)} MB) exceeds maximum ${caps.maxFileSizeMB} MB limit for ${caps.storageMode}.`
    });
  }

  const sessionId = uuidv4();
  try {
    let storageKey = '';
    let s3UploadId = null;

    if (caps.storageMode === 'railway-s3') {
      storageKey = buildS3Key(originalName);
      if (Number(totalChunks) > 1) {
        s3UploadId = await createS3Multipart(storageKey, mimeType);
      }
    } else {
      ensureLocalDirs();
      const ext = path.extname(originalName) || '';
      storageKey = `media-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
      const chunkDir = path.join(CHUNKS_DIR, sessionId);
      if (!fs.existsSync(chunkDir)) fs.mkdirSync(chunkDir, { recursive: true });
    }

    await db.execute(
      `INSERT INTO upload_sessions
       (session_id, original_name, mime_type, file_size, total_chunks, uploaded_parts, storage_mode, storage_key, s3_upload_id, status, created_by)
       VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?, 'in_progress', ?)`,
      [sessionId, originalName, mimeType, Number(fileSize), Number(totalChunks), caps.storageMode, storageKey, s3UploadId, req.user.id]
    );

    res.status(201).json({
      success: true,
      data: {
        sessionId,
        storageMode: caps.storageMode,
        chunkSizeBytes: caps.chunkSizeBytes,
        totalChunks: Number(totalChunks)
      }
    });
  } catch (error) {
    console.error('Chunked upload init error:', error);
    res.status(500).json({ success: false, message: `Failed to initialize upload session: ${error.message}` });
  }
});

// GET /api/media/upload-chunked/:sessionId/status
router.get('/upload-chunked/:sessionId/status', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM upload_sessions WHERE session_id = ?', [req.params.sessionId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Upload session not found' });
    }
    const sess = rows[0];
    const parts = sess.uploaded_parts ? JSON.parse(sess.uploaded_parts) : [];
    res.json({
      success: true,
      data: {
        sessionId: sess.session_id,
        status: sess.status,
        totalChunks: sess.total_chunks,
        uploadedPartNumbers: parts.map((p) => p.PartNumber)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to inspect upload session' });
  }
});

// POST /api/media/upload-chunked/:sessionId/part
router.post('/upload-chunked/:sessionId/part', authenticateToken, chunkUpload.single('chunk'), async (req, res) => {
  const partNumber = Number(req.body?.partNumber);
  if (!req.file || !Number.isInteger(partNumber) || partNumber < 1) {
    return res.status(400).json({ success: false, message: 'Valid partNumber and chunk payload are required' });
  }

  try {
    const [rows] = await db.execute('SELECT * FROM upload_sessions WHERE session_id = ?', [req.params.sessionId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Upload session not found' });
    }
    const sess = rows[0];
    if (sess.status !== 'in_progress') {
      return res.status(400).json({ success: false, message: `Upload session is already ${sess.status}` });
    }
    if (partNumber > sess.total_chunks) {
      return res.status(400).json({ success: false, message: `Part ${partNumber} exceeds totalChunks ${sess.total_chunks}` });
    }

    let partRecord = { PartNumber: partNumber, ETag: null, size: req.file.size };

    if (sess.storage_mode === 'railway-s3') {
      if (sess.total_chunks === 1) {
        await putS3Object(sess.storage_key, req.file.buffer, sess.mime_type);
        partRecord.ETag = '"single-put"';
      } else {
        const uploaded = await uploadS3Part(sess.storage_key, sess.s3_upload_id, partNumber, req.file.buffer);
        partRecord.ETag = uploaded.ETag;
      }
    } else {
      ensureLocalDirs();
      const chunkDir = path.join(CHUNKS_DIR, sess.session_id);
      if (!fs.existsSync(chunkDir)) fs.mkdirSync(chunkDir, { recursive: true });
      await fs.promises.writeFile(path.join(chunkDir, `part-${partNumber}`), req.file.buffer);
      partRecord.ETag = `local-${partNumber}`;
    }

    const existingParts = sess.uploaded_parts ? JSON.parse(sess.uploaded_parts) : [];
    const filtered = existingParts.filter((p) => p.PartNumber !== partNumber);
    filtered.push(partRecord);
    filtered.sort((a, b) => a.PartNumber - b.PartNumber);

    await db.execute(
      'UPDATE upload_sessions SET uploaded_parts = ? WHERE id = ?',
      [JSON.stringify(filtered), sess.id]
    );

    res.json({
      success: true,
      data: {
        partNumber,
        uploadedCount: filtered.length,
        totalChunks: sess.total_chunks
      }
    });
  } catch (error) {
    console.error('Upload chunk error:', error);
    if (error.code === 'ENOSPC') {
      return res.status(507).json({ success: false, message: 'Insufficient storage space on server disk.' });
    }
    res.status(500).json({ success: false, message: `Failed to store chunk ${partNumber}: ${error.message}` });
  }
});

// POST /api/media/upload-chunked/:sessionId/complete
router.post('/upload-chunked/:sessionId/complete', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM upload_sessions WHERE session_id = ?', [req.params.sessionId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Upload session not found' });
    }
    const sess = rows[0];
    if (sess.status === 'aborted') {
      return res.status(400).json({ success: false, message: 'Upload session was aborted' });
    }

    const parts = sess.uploaded_parts ? JSON.parse(sess.uploaded_parts) : [];
    if (parts.length < sess.total_chunks) {
      return res.status(400).json({
        success: false,
        message: `Incomplete upload: ${parts.length} of ${sess.total_chunks} chunks received`
      });
    }

    let storedFilename = sess.storage_key;
    let storedPath = '';
    const fileType = getFileType(sess.mime_type);

    if (sess.storage_mode === 'railway-s3') {
      if (sess.total_chunks > 1) {
        await completeS3Multipart(sess.storage_key, sess.s3_upload_id, parts);
      }
      storedFilename = `s3:${sess.storage_key}`;
      storedPath = '/api/media/stream/pending';
    } else {
      ensureLocalDirs();
      const finalPath = path.join(UPLOADS_DIR, sess.storage_key);
      const chunkDir = path.join(CHUNKS_DIR, sess.session_id);
      const writeStream = fs.createWriteStream(finalPath);
      try {
        for (let partNum = 1; partNum <= sess.total_chunks; partNum++) {
          const chunkData = await fs.promises.readFile(path.join(chunkDir, `part-${partNum}`));
          await new Promise((resolve, reject) => {
            writeStream.write(chunkData, (err) => (err ? reject(err) : resolve()));
          });
        }
        await new Promise((resolve, reject) => {
          writeStream.end((err) => (err ? reject(err) : resolve()));
        });
      } finally {
        if (fs.existsSync(chunkDir)) {
          fs.rmSync(chunkDir, { recursive: true, force: true });
        }
      }
      storedFilename = sess.storage_key;
      storedPath = `/uploads/${sess.storage_key}`;
    }

    // Insert MySQL media record ONLY AFTER storage completion succeeds
    const [result] = await db.execute(
      'INSERT INTO media (filename, original_name, file_type, mime_type, file_size, file_path) VALUES (?, ?, ?, ?, ?, ?)',
      [storedFilename, sess.original_name, fileType, sess.mime_type, sess.file_size, storedPath]
    );
    const mediaId = result.insertId;
    if (sess.storage_mode === 'railway-s3') {
      await db.execute('UPDATE media SET file_path = ? WHERE id = ?', [`/api/media/stream/${mediaId}`, mediaId]);
    }

    await db.execute("UPDATE upload_sessions SET status = 'completed' WHERE id = ?", [sess.id]);

    const [createdRows] = await db.execute('SELECT * FROM media WHERE id = ?', [mediaId]);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');

    res.status(201).json({
      success: true,
      message: 'File uploaded and finalized successfully',
      data: createdRows[0]
    });
  } catch (error) {
    console.error('Complete chunked upload error:', error);
    res.status(500).json({ success: false, message: `Failed to finalize upload: ${error.message}` });
  }
});

// POST /api/media/upload-chunked/:sessionId/abort
router.post('/upload-chunked/:sessionId/abort', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM upload_sessions WHERE session_id = ?', [req.params.sessionId]);
    if (rows.length > 0) {
      const sess = rows[0];
      if (sess.storage_mode === 'railway-s3' && sess.s3_upload_id) {
        await abortS3Multipart(sess.storage_key, sess.s3_upload_id);
      }
      const chunkDir = path.join(CHUNKS_DIR, sess.session_id);
      if (fs.existsSync(chunkDir)) {
        fs.rmSync(chunkDir, { recursive: true, force: true });
      }
      await db.execute("UPDATE upload_sessions SET status = 'aborted' WHERE id = ?", [sess.id]);
    }
    res.json({ success: true, message: 'Upload session aborted and temporary parts cleaned up' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to abort upload session' });
  }
});

// =====================================================
// Standard Media CRUD & Batch Deletion
// =====================================================

// GET /api/media - Get all media (also annotates active usage count for Media Library)
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { type, search } = req.query;
    let query = `
      SELECT m.*,
        (
          SELECT COUNT(DISTINCT b.id)
          FROM broadcasts b
          LEFT JOIN broadcast_displays bd ON b.id = bd.broadcast_id
          LEFT JOIN broadcast_playlist_items bpi ON b.id = bpi.broadcast_id
          WHERE b.status IN ('active', 'scheduled')
            AND (bd.media_id = m.id OR bpi.media_id = m.id)
        ) AS active_broadcast_count,
        (
          SELECT COUNT(*)
          FROM displays d
          WHERE d.current_content_id = m.id
        ) AS active_display_count
      FROM media m`;
    const params = [];

    const conditions = [];
    if (type && type !== 'all') {
      conditions.push('m.file_type = ?');
      params.push(type);
    }
    if (search) {
      conditions.push('m.original_name LIKE ?');
      params.push(`%${search}%`);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    query += ' ORDER BY m.uploaded_at DESC';

    const [media] = await db.execute(query, params);
    res.json({ success: true, data: media });
  } catch (error) {
    console.error('Get media error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch media' });
  }
});

// POST /api/media/delete-batch - Safely delete multiple unused media files (storage first, then DB)
router.post('/delete-batch', authenticateToken, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  if (ids.length === 0) {
    return res.status(400).json({ success: false, message: 'Select at least one media item to delete' });
  }

  const deletedIds = [];
  const skipped = [];
  const errors = [];

  for (const id of ids) {
    try {
      const [rows] = await db.execute('SELECT * FROM media WHERE id = ?', [id]);
      if (rows.length === 0) continue;
      const item = rows[0];

      const usage = await findMediaUsage(id);
      if (usage.inUse) {
        skipped.push({
          id,
          name: item.original_name,
          reason: 'Currently in use by an active broadcast or display',
          activeBroadcasts: usage.activeBroadcasts,
          activeDisplays: usage.activeDisplays
        });
        continue;
      }

      // Delete from storage FIRST before deleting database record
      await deleteStoredMediaObject(item);
      await db.execute('DELETE FROM media WHERE id = ?', [id]);
      deletedIds.push(id);
    } catch (err) {
      console.error(`Batch delete error for media ${id}:`, err);
      errors.push({ id, message: err.message });
    }
  }

  const io = req.app.get('io');
  if (io && deletedIds.length > 0) io.to('admin-room').emit('stats-update-needed');

  res.json({
    success: deletedIds.length > 0 || (skipped.length === 0 && errors.length === 0),
    message: `${deletedIds.length} deleted${skipped.length ? `, ${skipped.length} skipped (in active use)` : ''}${errors.length ? `, ${errors.length} failed` : ''}`,
    data: { deletedIds, skipped, errors }
  });
});

// POST /api/media/upload - Direct upload (<= 50 MB)
router.post('/upload', authenticateToken, directUpload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'No file uploaded' });
  }

  try {
    const savedMedia = await persistDirectFile(req.file);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.status(201).json({
      success: true,
      message: 'File uploaded successfully',
      data: savedMedia
    });
  } catch (error) {
    console.error('Upload error:', error);
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlink(req.file.path, () => {});
    }
    res.status(error.code === 'ENOSPC' ? 507 : 500).json({
      success: false,
      message: error.code === 'ENOSPC' ? 'Server disk is full. Use Railway Bucket storage or delete unused files.' : `Failed to save media: ${error.message}`
    });
  }
});

// POST /api/media/upload-multiple - Multiple small/medium files direct upload
router.post('/upload-multiple', authenticateToken, directUpload.array('files', 25), async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) {
    return res.status(400).json({ success: false, message: 'No files uploaded' });
  }

  const uploaded = [];
  try {
    for (const file of files) {
      const saved = await persistDirectFile(file);
      uploaded.push(saved);
    }
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.status(201).json({
      success: true,
      message: `${uploaded.length} file(s) uploaded successfully`,
      count: uploaded.length,
      data: uploaded
    });
  } catch (error) {
    console.error('Multiple upload error:', error);
    for (const file of files) {
      if (file?.path && fs.existsSync(file.path)) {
        fs.unlink(file.path, () => {});
      }
    }
    res.status(error.code === 'ENOSPC' ? 507 : 500).json({
      success: false,
      message: error.code === 'ENOSPC' ? 'Server disk is full.' : `Failed to upload files: ${error.message}`
    });
  }
});

// POST /api/media/announcement - Create text announcement (persisted in MySQL)
router.post('/announcement', authenticateToken, async (req, res) => {
  const { title, content } = req.body;

  if (!title || !content) {
    return res.status(400).json({ success: false, message: 'Title and content are required' });
  }

  try {
    const filename = `announcement-${Date.now()}.json`;
    const announcementData = { title, content, createdAt: new Date().toISOString() };
    const serialized = JSON.stringify(announcementData, null, 2);

    const [result] = await db.execute(
      'INSERT INTO media (filename, original_name, file_type, mime_type, file_size, file_path, content_data) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [filename, title, 'announcement', 'application/json', Buffer.byteLength(serialized), '/api/media/announcement/pending', serialized]
    );

    const mediaId = result.insertId;
    const publicPath = `/api/media/announcement/${mediaId}`;
    await db.execute('UPDATE media SET file_path = ? WHERE id = ?', [publicPath, mediaId]);

    const [newMedia] = await db.execute('SELECT * FROM media WHERE id = ?', [mediaId]);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.status(201).json({
      success: true,
      message: 'Announcement created successfully',
      data: newMedia[0]
    });
  } catch (error) {
    console.error('Announcement error:', error);
    res.status(500).json({ success: false, message: 'Failed to create announcement' });
  }
});

// =====================================================
// Parameterized Routes (/:id)
// =====================================================

// GET /api/media/:id/usage - Inspect active broadcasts & displays using this media
router.get('/:id/usage', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT id FROM media WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }
    const usage = await findMediaUsage(req.params.id);
    res.json({ success: true, data: usage });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to inspect media usage' });
  }
});

// POST /api/media/:id/detach - Safely remove media from active broadcasts/playlists/displays before deletion
router.post('/:id/detach', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM media WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }
    const affectedDisplayCodes = await detachMediaFromBroadcastsAndDisplays(req.params.id, req.app.get('io'));
    res.json({
      success: true,
      message: 'Removed media from active broadcasts and playlists safely',
      data: { affectedDisplays: affectedDisplayCodes }
    });
  } catch (error) {
    console.error('Detach media error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove media from active broadcasts' });
  }
});

// GET /api/media/:id - Get single media item
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM media WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }
    res.json({ success: true, data: rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch media item' });
  }
});

// DELETE /api/media/:id - Delete media from storage FIRST, then MySQL; blocks if actively in use unless force=true
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM media WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }

    const media = rows[0];
    const force = req.query.force === 'true' || req.body?.force === true;
    const usage = await findMediaUsage(req.params.id);

    if (usage.inUse && !force) {
      return res.status(409).json({
        success: false,
        inUse: true,
        message: 'This file is currently used in an active broadcast or display. Remove it from the broadcast before deleting.',
        data: usage
      });
    }

    if (usage.inUse && force) {
      await detachMediaFromBroadcastsAndDisplays(req.params.id, req.app.get('io'));
    }

    // MUST succeed deleting the physical/cloud object BEFORE removing the database row
    await deleteStoredMediaObject(media);

    await db.execute('DELETE FROM media WHERE id = ?', [req.params.id]);

    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.json({ success: true, message: 'Media file permanently deleted from storage and database' });
  } catch (error) {
    console.error('Delete media error:', error);
    res.status(500).json({ success: false, message: `Failed to delete media: ${error.message}` });
  }
});

module.exports = router;
