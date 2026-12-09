const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'broadcast_system_secret_key_2024_change_in_production';

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const cleanUsername = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!cleanUsername || !password) {
    return res.status(400).json({ success: false, message: 'Username and password are required' });
  }

  try {
    const [rows] = await db.execute(
      'SELECT * FROM admins WHERE LOWER(TRIM(username)) = LOWER(?)',
      [cleanUsername]
    );

    if (rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid username or password' });
    }

    const admin = rows[0];
    const isPasswordValid = await bcrypt.compare(password, admin.password_hash);

    if (!isPasswordValid) {
      return res.status(401).json({ success: false, message: 'Invalid username or password' });
    }

    const token = jwt.sign(
      { id: admin.id, username: admin.username },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: admin.id,
        username: admin.username,
        email: admin.email
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    if (error.code === 'ECONNREFUSED' || error.code === 'PROTOCOL_CONNECTION_LOST') {
      return res.status(503).json({
        success: false,
        message: 'Database connection failed: MySQL server is not reachable on port 3306.'
      });
    }
    if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      return res.status(503).json({
        success: false,
        message: 'Database access denied: Check DB_USER / DB_PASSWORD in backend/.env (or stop conflicting MySQL80 service).'
      });
    }
    if (error.code === 'ER_BAD_DB_ERROR' || error.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({
        success: false,
        message: 'Database "broadcast_system" or table "admins" not found. Ensure XAMPP MySQL is running and schema.sql is imported.'
      });
    }
    res.status(500).json({ success: false, message: `Server error during login: ${error.message}` });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.json({ success: true, message: 'Logged out successfully' });
});

// GET /api/auth/verify
router.get('/verify', async (req, res) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const [rows] = await db.execute('SELECT id, username, email FROM admins WHERE id = ?', [decoded.id]);

    if (rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Admin not found' });
    }

    res.json({ success: true, user: rows[0] });
  } catch (error) {
    res.status(403).json({ success: false, message: 'Invalid token' });
  }
});

// PUT /api/auth/change-password
router.put('/change-password', async (req, res) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ success: false, message: 'Unauthorized' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const { currentPassword, newPassword } = req.body;

    const [rows] = await db.execute('SELECT * FROM admins WHERE id = ?', [decoded.id]);
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Admin not found' });

    const admin = rows[0];
    const isValid = await bcrypt.compare(currentPassword, admin.password_hash);
    if (!isValid) return res.status(401).json({ success: false, message: 'Current password is incorrect' });

    const newHash = await bcrypt.hash(newPassword, 10);
    await db.execute('UPDATE admins SET password_hash = ? WHERE id = ?', [newHash, decoded.id]);

    res.json({ success: true, message: 'Password changed successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

module.exports = router;
