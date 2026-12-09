const mysql = require('mysql2/promise');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

function buildDbConfig() {
  const connectionUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;

  if (connectionUrl) {
    const parsed = new URL(connectionUrl);
    const sslRequired =
      process.env.DB_SSL === 'true' ||
      parsed.searchParams.get('ssl-mode')?.toUpperCase() === 'REQUIRED' ||
      parsed.searchParams.get('ssl') === 'true' ||
      (!['localhost', '127.0.0.1'].includes(parsed.hostname) && process.env.DB_SSL !== 'false');

    return {
      host: parsed.hostname,
      port: Number(parsed.port) || 3306,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, ''),
      ...(sslRequired ? { ssl: { rejectUnauthorized: false } } : {})
    };
  }

  const host = process.env.DB_HOST || '127.0.0.1';
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const useSsl = process.env.DB_SSL === 'true' || (!isLocal && process.env.DB_SSL !== 'false');

  return {
    host,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'broadcast_system',
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {})
  };
}

const dbConfig = buildDbConfig();

const pool = mysql.createPool({
  ...dbConfig,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0
});

// Test connection without crashing server immediately on transient MySQL startup delays
async function testConnection() {
  try {
    const connection = await pool.getConnection();
    await connection.query('SELECT 1');
    console.log(`✅ MySQL database "${dbConfig.database}" connected successfully (${dbConfig.host}:${dbConfig.port})`);
    connection.release();
    return {
      connected: true,
      host: dbConfig.host,
      port: dbConfig.port,
      database: dbConfig.database
    };
  } catch (error) {
    // If local database does not exist yet on a fresh XAMPP installation, create it safely
    if (
      error.code === 'ER_BAD_DB_ERROR' &&
      ['localhost', '127.0.0.1'].includes(dbConfig.host) &&
      dbConfig.database
    ) {
      try {
        const bootstrapConn = await mysql.createConnection({
          host: dbConfig.host,
          port: dbConfig.port,
          user: dbConfig.user,
          password: dbConfig.password
        });
        await bootstrapConn.query(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database.replace(/`/g, '')}\``);
        await bootstrapConn.end();

        const retryConn = await pool.getConnection();
        await retryConn.query('SELECT 1');
        retryConn.release();
        console.log(`✅ Created and connected local MySQL database "${dbConfig.database}"`);
        return {
          connected: true,
          host: dbConfig.host,
          port: dbConfig.port,
          database: dbConfig.database
        };
      } catch (bootstrapErr) {
        console.error('❌ Database bootstrap failed:', bootstrapErr.message);
      }
    }

    console.error('❌ Database connection failed:', error.message);
    return {
      connected: false,
      error: error.message,
      code: error.code,
      host: dbConfig.host,
      port: dbConfig.port,
      database: dbConfig.database
    };
  }
}

pool.testConnection = testConnection;
pool.dbConfigSummary = {
  host: dbConfig.host,
  port: dbConfig.port,
  database: dbConfig.database
};

module.exports = pool;
