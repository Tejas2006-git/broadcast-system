const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const fs = require('fs');
const bcrypt = require('bcrypt');
const db = require('./db');
const { getLanAddresses, getPrimaryLanIp } = require('./utils/network');
const { getDisplayPlaybackPayload } = require('./utils/playlistHelper');
const {
  UPLOADS_DIR,
  CHUNKS_DIR,
  getStorageCapabilities,
  abortS3Multipart
} = require('./utils/storage');

// Ensure uploads folder exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Routes
const authRoutes = require('./routes/auth');
const displayRoutes = require('./routes/displays');
const mediaRoutes = require('./routes/media');
const broadcastRoutes = require('./routes/broadcasts');
const tvRoutes = require('./routes/tv');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// Build allowed CORS origins from FRONTEND_URL (comma-separated) + local dev origins
const configuredOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

function isOriginAllowed(origin) {
  if (!origin) return true; // Non-browser clients / health checks
  const normalized = origin.replace(/\/+$/, '');
  if (configuredOrigins.includes(normalized)) return true;
  if (process.env.ALLOW_VERCEL_PREVIEWS === 'true' && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalized)) {
    return true;
  }

  // Allow any of this host's active LAN IPs or local/private Wi-Fi network origins
  try {
    const parsed = new URL(normalized);
    const lanIps = getLanAddresses().map((a) => a.address);
    if (lanIps.includes(parsed.hostname)) {
      return true;
    }
  } catch {
    // ignore malformed origin
  }

  if (process.env.NODE_ENV !== 'production') {
    return /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|169\.254\.\d+\.\d+)(:\d+)?$/i.test(normalized);
  }
  return false;
}

const corsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`CORS policy blocked origin: ${origin}`));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  credentials: true
};

const io = new Server(server, {
  cors: corsOptions,
  transports: ['websocket', 'polling']
});

// Middleware
app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files
app.use('/uploads', express.static(uploadsDir));

// Make io accessible to routes
app.set('io', io);

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    success: true,
    service: 'broadcast-system-backend',
    message: 'Smart Campus Digital Signage & Broadcast Management API',
    endpoints: {
      health: '/api/health',
      auth: '/api/auth',
      displays: '/api/displays',
      media: '/api/media',
      broadcasts: '/api/broadcasts',
      tv: '/api/tv'
    }
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/displays', displayRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/broadcasts', broadcastRoutes);
app.use('/api/tv', tvRoutes);

// Health check (reports both backend and real MySQL connection status)
app.get('/api/health', async (req, res) => {
  const dbStatus = await db.testConnection();
  const storageCaps = getStorageCapabilities();
  const storageMode = storageCaps.storageMode;

  if (dbStatus.connected) {
    return res.json({
      success: true,
      status: 'ok',
      service: 'broadcast-system-backend',
      environment: process.env.NODE_ENV || 'development',
      backend: 'running',
      database: 'connected',
      storage: storageMode,
      maxUploadMB: storageCaps.maxFileSizeMB,
      chunkSizeMB: storageCaps.chunkSizeMB,
      dbHost: dbStatus.host,
      dbPort: dbStatus.port,
      dbName: dbStatus.database,
      lanIp: getPrimaryLanIp(),
      lanIps: getLanAddresses(),
      message: 'Broadcast System API and MySQL database are healthy',
      timestamp: new Date()
    });
  }
  return res.status(503).json({
    success: false,
    status: 'degraded',
    service: 'broadcast-system-backend',
    environment: process.env.NODE_ENV || 'development',
    backend: 'running',
    database: 'disconnected',
    storage: storageMode,
    dbHost: dbStatus.host,
    dbPort: dbStatus.port,
    dbName: dbStatus.database,
    message: `Backend is running, but MySQL connection failed: ${dbStatus.error}`,
    error: process.env.NODE_ENV === 'production' ? 'Database unavailable' : dbStatus.error,
    timestamp: new Date()
  });
});

// =====================================================
// Socket.IO Real-Time Communication
// =====================================================

// Store connected displays and admin clients
const connectedDisplays = new Map(); // displayId -> socket
const adminSockets = new Set();

io.on('connection', (socket) => {
  console.log(`🔌 Client connected: ${socket.id}`);

  // Admin dashboard joins admin room
  socket.on('join-admin', () => {
    adminSockets.add(socket.id);
    socket.join('admin-room');
    console.log(`👨‍💼 Admin joined: ${socket.id}`);

    // Send current online display list to admin
    const onlineDisplays = [...connectedDisplays.keys()];
    socket.emit('displays-status', { onlineDisplays });
  });

  socket.on('stats-update-needed', () => {
    emitStatsUpdate();
  });

  // TV player waits for admin to claim its 6-digit pairing code
  socket.on('join-pairing', (data) => {
    const cleanCode = String(data?.code || '').trim().toUpperCase();
    if (cleanCode) {
      socket.join(`pair-${cleanCode}`);
    }
  });

  // Display player registers itself
  socket.on('register-display', async (data) => {
    const { displayId } = data;
    if (!displayId) return;

    // Store the socket mapping
    connectedDisplays.set(displayId, socket.id);
    socket.join(`display-${displayId}`);
    socket.displayId = displayId;

    console.log(`📺 Display registered: ${displayId} (socket: ${socket.id})`);

    // Check display state and update online status if active
    try {
      const payloadResult = await getDisplayPlaybackPayload(db, displayId);

      if (payloadResult) {
        const { display, playback } = payloadResult;
        if (!display.is_active) {
          socket.emit('tv-disconnected', {
            displayId,
            message: 'TV has been disconnected by administrator. Waiting to reconnect...'
          });
          return;
        }

        await db.execute(
          "UPDATE displays SET status = 'online', last_active = NOW(), connected_at = COALESCE(connected_at, NOW()) WHERE display_id = ?",
          [displayId]
        );

        // Send current content / full ordered playlist to the display
        socket.emit('content-update', playback);
      }

      // Notify admin of status change
      io.to('admin-room').emit('display-status-change', {
        displayId,
        status: 'online'
      });

      // Update stats for admin
      emitStatsUpdate();
    } catch (err) {
      console.error('Error registering display:', err);
    }
  });

  // Handle display heartbeat
  socket.on('display-heartbeat', async (data) => {
    const { displayId } = data || {};
    if (displayId) {
      try {
        await db.execute(
          "UPDATE displays SET status = 'online', last_active = NOW() WHERE display_id = ? AND is_active = TRUE",
          [displayId]
        );
      } catch (err) {}
    }
  });

  // Handle real-time delivery & playback acknowledgement from TV/Display receiver
  socket.on('broadcast-ack', async (data) => {
    const { displayId, broadcastId, broadcastDbId, mediaId, status, error } = data || {};
    if (!displayId || !status) return;
    const validStatus = status === 'failed' ? 'failed' : 'playing';
    try {
      const [dispRows] = await db.execute('SELECT id FROM displays WHERE display_id = ?', [displayId]);
      if (dispRows.length === 0) return;
      const dispDbId = dispRows[0].id;

      let targetBcDbId = broadcastDbId;
      if (!targetBcDbId && broadcastId) {
        const [bcRows] = await db.execute('SELECT id FROM broadcasts WHERE broadcast_id = ?', [broadcastId]);
        if (bcRows.length > 0) targetBcDbId = bcRows[0].id;
      }

      if (targetBcDbId) {
        await db.execute(
          'UPDATE broadcast_displays SET status = ?, error_message = ? WHERE broadcast_id = ? AND display_id = ?',
          [validStatus, error || null, targetBcDbId, dispDbId]
        );
      } else if (mediaId) {
        await db.execute(
          `UPDATE broadcast_displays bd
           JOIN broadcasts b ON bd.broadcast_id = b.id
           SET bd.status = ?, bd.error_message = ?
           WHERE bd.display_id = ? AND bd.media_id = ? AND b.status = 'active'`,
          [validStatus, error || null, dispDbId, mediaId]
        );
      }

      io.to('admin-room').emit('broadcast-delivery-update', {
        displayId,
        broadcastId: broadcastId || null,
        mediaId: mediaId || null,
        status: validStatus,
        error: error || null,
        timestamp: new Date()
      });
    } catch (err) {
      console.error('broadcast-ack error:', err.message);
    }
  });

  // Admin requests broadcast to displays
  socket.on('start-broadcast', async (data) => {
    const { broadcastId, displayIds, mediaInfo, broadcastType, assignments } = data;

    console.log(`📡 Broadcasting to displays:`, displayIds);

    if (broadcastType === 'group') {
      // Send same content to all selected displays
      displayIds.forEach(displayId => {
        io.to(`display-${displayId}`).emit('content-update', {
          displayId,
          broadcastId,
          mediaId: mediaInfo.id,
          mediaName: mediaInfo.original_name,
          fileType: mediaInfo.file_type,
          filePath: mediaInfo.file_path,
          mimeType: mediaInfo.mime_type,
          broadcastType: 'group'
        });
      });
    } else if (broadcastType === 'individual') {
      // Send different content to each display
      assignments.forEach(({ displayId, mediaInfo: media }) => {
        io.to(`display-${displayId}`).emit('content-update', {
          displayId,
          broadcastId,
          mediaId: media.id,
          mediaName: media.original_name,
          fileType: media.file_type,
          filePath: media.file_path,
          mimeType: media.mime_type,
          broadcastType: 'individual'
        });
      });
    }

    // Confirm to admin
    socket.emit('broadcast-confirmed', {
      broadcastId,
      displayCount: displayIds ? displayIds.length : (assignments ? assignments.length : 0),
      timestamp: new Date()
    });
  });

  // Stop broadcast on specific displays
  socket.on('stop-broadcast', (data) => {
    const { displayIds } = data;
    displayIds.forEach(displayId => {
      io.to(`display-${displayId}`).emit('content-update', {
        displayId,
        mediaId: null,
        action: 'stop'
      });
    });
  });

  // Admin requests display screenshot/ping
  socket.on('ping-display', (data) => {
    const { displayId } = data;
    io.to(`display-${displayId}`).emit('ping', { timestamp: Date.now() });
  });

  // Handle disconnection
  socket.on('disconnect', async () => {
    console.log(`❌ Client disconnected: ${socket.id}`);

    // Check if it was a display
    if (socket.displayId) {
      connectedDisplays.delete(socket.displayId);
      try {
        await db.execute(
          "UPDATE displays SET status = 'offline' WHERE display_id = ?",
          [socket.displayId]
        );
        io.to('admin-room').emit('display-status-change', {
          displayId: socket.displayId,
          status: 'offline'
        });
        emitStatsUpdate();
      } catch (err) {
        console.error('Error updating display offline status:', err);
      }
    }

    // Check if it was an admin
    if (adminSockets.has(socket.id)) {
      adminSockets.delete(socket.id);
    }
  });
});

// Emit updated stats to all admins
async function emitStatsUpdate() {
  try {
    const [totalResult] = await db.execute('SELECT COUNT(*) as total FROM displays');
    const [onlineResult] = await db.execute("SELECT COUNT(*) as online FROM displays WHERE status = 'online'");
    const [offlineResult] = await db.execute("SELECT COUNT(*) as offline FROM displays WHERE status = 'offline'");
    const [mediaResult] = await db.execute('SELECT COUNT(*) as total FROM media');
    const [broadcastResult] = await db.execute("SELECT COUNT(*) as active FROM broadcasts WHERE status = 'active'");

    io.to('admin-room').emit('stats-update', {
      totalDisplays: totalResult[0].total,
      onlineDisplays: onlineResult[0].online,
      offlineDisplays: offlineResult[0].offline,
      totalMedia: mediaResult[0].total,
      activeBroadcasts: broadcastResult[0].active
    });
  } catch (err) {
    console.error('Stats update error:', err);
  }
}

// =====================================================
// Database Initialization (ensure tables, migrations & seed data)
// =====================================================
async function initDatabase() {
  try {
    await db.execute(`
      CREATE TABLE IF NOT EXISTS admins (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        email VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS displays (
        id INT AUTO_INCREMENT PRIMARY KEY,
        display_id VARCHAR(20) UNIQUE NOT NULL,
        name VARCHAR(100) NOT NULL,
        location VARCHAR(200),
        description TEXT,
        status ENUM('online', 'offline') DEFAULT 'offline',
        is_active BOOLEAN DEFAULT TRUE,
        current_content_id INT DEFAULT NULL,
        current_broadcast_id INT DEFAULT NULL,
        connected_at TIMESTAMP NULL,
        last_active TIMESTAMP NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    const [dispColCheck] = await db.execute(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'displays' AND COLUMN_NAME = 'connected_at'`
    );
    if (dispColCheck[0].cnt === 0) {
      await db.execute('ALTER TABLE displays ADD COLUMN connected_at TIMESTAMP NULL');
      console.log('✅ Migrated displays table: added connected_at column');
    }

    await db.execute(`
      CREATE TABLE IF NOT EXISTS tv_pairing_codes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(12) UNIQUE NOT NULL,
        tv_name VARCHAR(100) NULL,
        location VARCHAR(200) NULL,
        display_id VARCHAR(20) NULL,
        source ENUM('admin', 'tv') DEFAULT 'admin',
        status ENUM('pending', 'paired', 'expired') DEFAULT 'pending',
        expires_at TIMESTAMP NOT NULL,
        paired_at TIMESTAMP NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const [pairSourceCheck] = await db.execute(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tv_pairing_codes' AND COLUMN_NAME = 'source'`
    );
    if (pairSourceCheck[0].cnt === 0) {
      await db.execute("ALTER TABLE tv_pairing_codes ADD COLUMN source ENUM('admin', 'tv') DEFAULT 'admin'");
      console.log('✅ Migrated tv_pairing_codes table: added source column');
    }

    await db.execute(`
      CREATE TABLE IF NOT EXISTS media (
        id INT AUTO_INCREMENT PRIMARY KEY,
        filename VARCHAR(255) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        file_type ENUM('image', 'video', 'pdf', 'announcement') NOT NULL,
        mime_type VARCHAR(100),
        file_size BIGINT DEFAULT 0,
        file_path VARCHAR(500) NOT NULL,
        thumbnail_path VARCHAR(500),
        content_data LONGTEXT NULL,
        duration INT DEFAULT NULL,
        width INT DEFAULT NULL,
        height INT DEFAULT NULL,
        tags VARCHAR(500),
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Safely migrate existing databases missing content_data column (compatible with MySQL 8 & MariaDB)
    const [colCheck] = await db.execute(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'media' AND COLUMN_NAME = 'content_data'`
    );
    if (colCheck[0].cnt === 0) {
      await db.execute('ALTER TABLE media ADD COLUMN content_data LONGTEXT NULL');
      console.log('✅ Migrated media table: added content_data column for persistent announcements');
    }

    await db.execute(`
      CREATE TABLE IF NOT EXISTS broadcasts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        broadcast_id VARCHAR(50) UNIQUE NOT NULL,
        title VARCHAR(200) NOT NULL,
        broadcast_type ENUM('group', 'individual', 'playlist') DEFAULT 'group',
        status ENUM('active', 'scheduled', 'completed', 'failed', 'stopped') DEFAULT 'scheduled',
        start_time TIMESTAMP NULL,
        end_time TIMESTAMP NULL,
        duration INT DEFAULT NULL,
        loop_playlist BOOLEAN DEFAULT TRUE,
        image_duration INT DEFAULT 10,
        priority ENUM('low', 'normal', 'high', 'urgent') DEFAULT 'normal',
        display_count INT DEFAULT 0,
        notes TEXT,
        created_by INT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
      )
    `);

    // Safely extend broadcasts table for playlist support on existing DBs
    const [bcTypeInfo] = await db.execute(
      `SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'broadcasts' AND COLUMN_NAME = 'broadcast_type'`
    );
    if (bcTypeInfo[0]?.COLUMN_TYPE && !bcTypeInfo[0].COLUMN_TYPE.includes('playlist')) {
      await db.execute("ALTER TABLE broadcasts MODIFY COLUMN broadcast_type ENUM('group', 'individual', 'playlist') DEFAULT 'group'");
      console.log('✅ Migrated broadcasts table: extended broadcast_type enum for playlist');
    }

    const [bcLoopCheck] = await db.execute(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'broadcasts' AND COLUMN_NAME = 'loop_playlist'`
    );
    if (bcLoopCheck[0].cnt === 0) {
      await db.execute('ALTER TABLE broadcasts ADD COLUMN loop_playlist BOOLEAN DEFAULT TRUE');
      console.log('✅ Migrated broadcasts table: added loop_playlist column');
    }

    const [bcImgDurCheck] = await db.execute(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'broadcasts' AND COLUMN_NAME = 'image_duration'`
    );
    if (bcImgDurCheck[0].cnt === 0) {
      await db.execute('ALTER TABLE broadcasts ADD COLUMN image_duration INT DEFAULT 10');
      console.log('✅ Migrated broadcasts table: added image_duration column');
    }

    await db.execute(`
      CREATE TABLE IF NOT EXISTS broadcast_playlist_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        broadcast_id INT NOT NULL,
        media_id INT NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        duration_seconds INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE,
        FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE,
        INDEX idx_broadcast_order (broadcast_id, sort_order)
      )
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS upload_sessions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(64) UNIQUE NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        mime_type VARCHAR(100) NOT NULL,
        file_size BIGINT NOT NULL,
        total_chunks INT NOT NULL,
        uploaded_parts LONGTEXT NULL,
        storage_mode ENUM('railway-s3', 'cloudinary', 'local') NOT NULL DEFAULT 'local',
        storage_key VARCHAR(500) NOT NULL,
        s3_upload_id VARCHAR(255) NULL,
        status ENUM('in_progress', 'completed', 'aborted') DEFAULT 'in_progress',
        created_by INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    await cleanupOrphanedUploads();

    await db.execute(`
      CREATE TABLE IF NOT EXISTS broadcast_displays (
        id INT AUTO_INCREMENT PRIMARY KEY,
        broadcast_id INT NOT NULL,
        display_id INT NOT NULL,
        media_id INT NOT NULL,
        status ENUM('pending', 'playing', 'completed', 'failed') DEFAULT 'pending',
        error_message TEXT NULL,
        assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE,
        FOREIGN KEY (display_id) REFERENCES displays(id) ON DELETE CASCADE,
        FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE,
        UNIQUE KEY unique_broadcast_display (broadcast_id, display_id)
      )
    `);

    const [bdColCheck] = await db.execute(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'broadcast_displays' AND COLUMN_NAME = 'error_message'`
    );
    if (bdColCheck[0].cnt === 0) {
      await db.execute('ALTER TABLE broadcast_displays ADD COLUMN error_message TEXT NULL');
      console.log('✅ Migrated broadcast_displays table: added error_message column');
    }

    // Seed default admin if not exists
    const [admins] = await db.execute('SELECT id FROM admins LIMIT 1');
    if (admins.length === 0) {
      const passwordHash = await bcrypt.hash('admin123', 10);
      await db.execute(
        'INSERT INTO admins (username, password_hash, email) VALUES (?, ?, ?)',
        ['admin', passwordHash, 'admin@broadcastsystem.com']
      );
      console.log('✅ Default admin created: username=admin, password=admin123');
    }

    // Seed 11 sample displays if displays table is empty
    const [dispCount] = await db.execute('SELECT COUNT(*) AS cnt FROM displays');
    if (dispCount[0].cnt === 0) {
      const sampleDisplays = [
        ['LED01', 'LED Display 01', 'Main Lobby', 'Primary entrance display'],
        ['LED02', 'LED Display 02', 'Reception Area', 'Guest reception display'],
        ['LED03', 'LED Display 03', 'Conference Room A', 'Conference room display'],
        ['LED04', 'LED Display 04', 'Conference Room B', 'Secondary conference display'],
        ['LED05', 'LED Display 05', 'Cafeteria', 'Staff cafeteria display'],
        ['LED06', 'LED Display 06', 'Main Corridor', 'Hallway display - Floor 1'],
        ['LED07', 'LED Display 07', 'Second Floor Lobby', 'Second floor entrance'],
        ['LED08', 'LED Display 08', 'HR Department', 'HR department display'],
        ['LED09', 'LED Display 09', 'IT Department', 'IT department display'],
        ['LED10', 'LED Display 10', 'Executive Lounge', 'Executive area display'],
        ['LED11', 'LED Display 11', 'Exit Gate', 'Building exit display']
      ];
      for (const [displayId, name, location, description] of sampleDisplays) {
        await db.execute(
          "INSERT IGNORE INTO displays (display_id, name, location, description, status, is_active) VALUES (?, ?, ?, ?, 'offline', TRUE)",
          [displayId, name, location, description]
        );
      }
      console.log('✅ Seeded 11 sample LED displays (LED01-LED11)');
    }
  } catch (err) {
    console.error('Database init error:', err.message);
  }
}

// =====================================================
// Broadcast status auto-updater (runs every 30 seconds)
// =====================================================
setInterval(async () => {
  try {
    // Complete broadcasts that have passed their end_time
    await db.execute(
      `UPDATE broadcasts SET status = 'completed' 
       WHERE status = 'active' AND end_time IS NOT NULL AND end_time < NOW()`
    );

    // Activate scheduled broadcasts that have reached their start_time
    const [toActivate] = await db.execute(
      `SELECT b.*, bd.display_id, bd.media_id FROM broadcasts b
       JOIN broadcast_displays bd ON b.id = bd.broadcast_id
       WHERE b.status = 'scheduled' AND b.start_time <= NOW()`
    );

    for (const broadcast of toActivate) {
      await db.execute(
        "UPDATE broadcasts SET status = 'active' WHERE id = ?",
        [broadcast.id]
      );
      await db.execute(
        "UPDATE displays SET current_content_id = ?, current_broadcast_id = ? WHERE id = ?",
        [broadcast.media_id, broadcast.id, broadcast.display_id]
      );

      // Get display info to emit socket event with full playlist support
      const [dispRows] = await db.execute('SELECT display_id FROM displays WHERE id = ?', [broadcast.display_id]);
      if (dispRows.length > 0) {
        const result = await getDisplayPlaybackPayload(db, dispRows[0].display_id);
        if (result?.playback) {
          io.to(`display-${dispRows[0].display_id}`).emit('content-update', result.playback);
        }
      }
    }

    if (toActivate.length > 0) emitStatsUpdate();
  } catch (err) {
    // Silently continue
  }
}, 30000);

// Clean up orphaned temporary chunks and leftover failed partial writes (never touches DB media files)
async function cleanupOrphanedUploads() {
  try {
    // 1. Clean expired in_progress upload sessions (> 24h)
    const [stale] = await db.execute(
      "SELECT * FROM upload_sessions WHERE status = 'in_progress' AND created_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)"
    );
    for (const sess of stale) {
      if (sess.storage_mode === 'railway-s3' && sess.s3_upload_id) {
        await abortS3Multipart(sess.storage_key, sess.s3_upload_id);
      }
      const chunkDir = path.join(CHUNKS_DIR, sess.session_id);
      if (fs.existsSync(chunkDir)) {
        fs.rmSync(chunkDir, { recursive: true, force: true });
      }
      await db.execute("UPDATE upload_sessions SET status = 'aborted' WHERE id = ?", [sess.id]);
    }

    // 2. Clean leftover partial multer files in /uploads that have no matching row in media table
    if (fs.existsSync(UPLOADS_DIR)) {
      const [mediaRows] = await db.execute('SELECT file_path FROM media');
      const activeLocalFiles = new Set(
        mediaRows
          .map((r) => r.file_path || '')
          .filter((p) => p.startsWith('/uploads/'))
          .map((p) => p.replace(/^\/uploads\//, ''))
      );
      const entries = fs.readdirSync(UPLOADS_DIR);
      for (const name of entries) {
        if (name === '.gitkeep' || name === '.chunks') continue;
        if (!activeLocalFiles.has(name) && name.startsWith('media-')) {
          const full = path.join(UPLOADS_DIR, name);
          try {
            if (fs.statSync(full).isFile()) {
              fs.unlinkSync(full);
              console.log(`🧹 Removed orphaned partial upload: ${name}`);
            }
          } catch {
            // ignore unlink errors
          }
        }
      }
    }
  } catch (err) {
    console.warn('Orphaned upload cleanup warning:', err.message);
  }
}

// Production-safe global error handler (explicitly maps Multer and ENOSPC errors)
app.use((err, req, res, next) => {
  console.error('Unhandled API error:', err.message);
  if (res.headersSent) return next(err);

  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      success: false,
      message: 'File chunk or payload exceeds allowed request limit. Use chunked upload for large videos.'
    });
  }
  if (err.code === 'ENOSPC') {
    return res.status(507).json({
      success: false,
      message: 'Server disk storage is full (ENOSPC). Delete unused media or use cloud bucket storage.'
    });
  }

  const status = err.status || (err.message?.startsWith('CORS') ? 403 : 500);
  res.status(status).json({
    success: false,
    message: process.env.NODE_ENV === 'production' && status === 500
      ? 'Internal server error'
      : err.message || 'Server error'
  });
});

// Start server
const PORT = Number(process.env.PORT) || 5000;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ Port ${PORT} is already in use (EADDRINUSE).`);
    console.error(`   Stop the existing process on port ${PORT} first (e.g., run "netstat -ano | findstr :${PORT}" then "taskkill /PID <pid> /F").\n`);
    process.exit(1);
  }
  console.error('Server error:', err);
});

server.listen(PORT, '0.0.0.0', async () => {
  const lanIp = getPrimaryLanIp();
  console.log(`\n🚀 Broadcast System Server running on port ${PORT} (0.0.0.0)`);
  console.log(`📡 Socket.IO enabled for real-time communication`);
  console.log(`🌐 Local API: http://localhost:${PORT}/api`);
  if (lanIp) {
    console.log(`📱 LAN API:   http://${lanIp}:${PORT}/api`);
  }
  console.log(`🩺 Health:    http://localhost:${PORT}/api/health`);
  console.log(`📁 Uploads:   http://localhost:${PORT}/uploads\n`);
  const dbStatus = await db.testConnection();
  if (dbStatus.connected) {
    await initDatabase();
  } else {
    console.warn('⚠️  Retrying database initialization in 5 seconds...');
    setTimeout(async () => {
      const retry = await db.testConnection();
      if (retry.connected) await initDatabase();
    }, 5000);
  }
});

module.exports = { app, io };
