const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v2: cloudinary } = require('cloudinary');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');

// Configure Cloudinary if credentials are present (persistent cloud storage for production)
const useCloudinary = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (useCloudinary) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  });
}

// Configure multer temp/local storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '..', 'uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, `media-${uniqueSuffix}${ext}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowedTypes = [
    'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp',
    'video/mp4', 'video/webm', 'video/ogg',
    'application/pdf'
  ];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`File type ${file.mimetype} is not allowed`), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 500 * 1024 * 1024 } // 500MB limit
});

// Determine file type category
function getFileType(mimetype) {
  if (mimetype.startsWith('image/')) return 'image';
  if (mimetype.startsWith('video/')) return 'video';
  if (mimetype === 'application/pdf') return 'pdf';
  return 'other';
}

// Public endpoint so LED display players can fetch DB-stored announcement content without auth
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
    // Fallback for legacy announcements stored on disk
    if (row.file_path && row.file_path.startsWith('/uploads/')) {
      const diskPath = path.join(__dirname, '..', row.file_path.replace('/uploads/', 'uploads/'));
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

// GET /api/media - Get all media
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { type, search } = req.query;
    let query = 'SELECT * FROM media';
    const params = [];

    const conditions = [];
    if (type && type !== 'all') {
      conditions.push('file_type = ?');
      params.push(type);
    }
    if (search) {
      conditions.push('original_name LIKE ?');
      params.push(`%${search}%`);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    query += ' ORDER BY uploaded_at DESC';

    const [media] = await db.execute(query, params);
    res.json({ success: true, data: media });
  } catch (error) {
    console.error('Get media error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch media' });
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

// Persist a single multer uploaded file to Cloudinary (if configured) or /uploads and MySQL
async function persistUploadedFile(file) {
  const { originalname, filename, mimetype, size, path: diskPath } = file;
  const fileType = getFileType(mimetype);

  let storedFilename = filename;
  let storedPath = `/uploads/${filename}`;

  if (useCloudinary) {
    const resourceType = fileType === 'pdf' ? 'raw' : 'auto';
    const uploadResult = await cloudinary.uploader.upload(diskPath, {
      folder: 'broadcast-system',
      resource_type: resourceType,
      use_filename: true
    });
    storedFilename = `cloudinary:${uploadResult.resource_type}:${uploadResult.public_id}`;
    storedPath = uploadResult.secure_url;

    if (fs.existsSync(diskPath)) {
      fs.unlink(diskPath, () => {});
    }
  } else if (process.env.NODE_ENV === 'production') {
    console.warn('⚠️  Uploading to local disk/volume because CLOUDINARY_* env vars are not set.');
  }

  const [result] = await db.execute(
    'INSERT INTO media (filename, original_name, file_type, mime_type, file_size, file_path) VALUES (?, ?, ?, ?, ?, ?)',
    [storedFilename, originalname, fileType, mimetype, size, storedPath]
  );

  const [newMedia] = await db.execute('SELECT * FROM media WHERE id = ?', [result.insertId]);
  return newMedia[0];
}

// POST /api/media/upload - Upload single media file (Cloudinary in cloud mode, local /uploads fallback)
router.post('/upload', authenticateToken, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'No file uploaded' });
  }

  try {
    const savedMedia = await persistUploadedFile(req.file);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.status(201).json({
      success: true,
      message: 'File uploaded successfully',
      data: savedMedia
    });
  } catch (error) {
    console.error('Upload error:', error);
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlink(req.file.path, () => {});
    }
    res.status(500).json({ success: false, message: `Failed to save media: ${error.message}` });
  }
});

// POST /api/media/upload-multiple - Upload multiple media files in sequence without overwriting
router.post('/upload-multiple', authenticateToken, upload.array('files', 25), async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) {
    return res.status(400).json({ success: false, message: 'No files uploaded' });
  }

  const uploaded = [];
  try {
    for (const file of files) {
      const saved = await persistUploadedFile(file);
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
    res.status(500).json({ success: false, message: `Failed to upload multiple files: ${error.message}` });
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

// DELETE /api/media/:id - Delete media item
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM media WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }

    const media = rows[0];

    // Delete from Cloudinary if stored there
    if (useCloudinary && media.filename && media.filename.startsWith('cloudinary:')) {
      const parts = media.filename.split(':');
      const resourceType = parts[1] || 'image';
      const publicId = parts.slice(2).join(':');
      if (publicId) {
        await cloudinary.uploader.destroy(publicId, { resource_type: resourceType }).catch((err) => {
          console.warn('Cloudinary destroy warning:', err.message);
        });
      }
    } else if (media.file_path && media.file_path.startsWith('/uploads/')) {
      const filePath = path.join(__dirname, '..', media.file_path.replace('/uploads/', 'uploads/'));
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    await db.execute(
      'UPDATE displays SET current_content_id = NULL WHERE current_content_id = ?',
      [req.params.id]
    );
    await db.execute('DELETE FROM media WHERE id = ?', [req.params.id]);
    const io = req.app.get('io');
    if (io) io.to('admin-room').emit('stats-update-needed');
    res.json({ success: true, message: 'Media deleted successfully' });
  } catch (error) {
    console.error('Delete media error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete media' });
  }
});

module.exports = router;
