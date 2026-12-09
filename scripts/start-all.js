const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function ensureBackendEnv() {
  const envPath = path.join(backendDir, '.env');
  const examplePath = path.join(backendDir, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    fs.copyFileSync(examplePath, envPath);
    console.log('✅ Created backend/.env from backend/.env.example');
  }
}

function hasMissingDependencies(dir) {
  const pkgPath = path.join(dir, 'package.json');
  const modulesDir = path.join(dir, 'node_modules');
  if (!fs.existsSync(modulesDir)) return true;
  if (!fs.existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const allDeps = Object.keys({
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {})
    });
    return allDeps.some((dep) => !fs.existsSync(path.join(modulesDir, dep, 'package.json')));
  } catch {
    return true;
  }
}

function ensureDependencies(dir, label) {
  if (hasMissingDependencies(dir)) {
    console.log(`📦 Installing/updating ${label} dependencies...`);
    const res = process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/c', 'npm', 'install'], { cwd: dir, stdio: 'inherit', shell: false })
      : spawnSync('npm', ['install'], { cwd: dir, stdio: 'inherit', shell: false });
    if (res.status !== 0) {
      console.error(`❌ Failed to install ${label} dependencies.`);
      process.exit(res.status || 1);
    }
  }
}

function checkPortOpen(host = '127.0.0.1', port = 3306) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(1500);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => {
      resolve(false);
    });
    socket.connect(port, host);
  });
}

function checkBackendHealth(port = 5000) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, { timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({ statusCode: res.statusCode, data: parsed });
        } catch {
          resolve({ statusCode: res.statusCode, data: null });
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

function streamWithPrefix(stream, prefix, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`${prefix} ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${prefix} ${buffer}\n`);
    }
  });
}

async function main() {
  console.log('===================================================================');
  console.log('  Smart Campus Digital Signage & Broadcast Management System');
  console.log('===================================================================');

  ensureBackendEnv();
  ensureDependencies(backendDir, 'Backend');
  ensureDependencies(frontendDir, 'Frontend');

  const mysqlUp = await checkPortOpen('127.0.0.1', 3306);
  if (!mysqlUp) {
    console.warn('\n⚠️  Warning: MySQL is not running on port 3306.');
    console.warn('   Please start XAMPP MySQL before signing in.\n');
  } else {
    console.log('✅ MySQL detected on port 3306.');
  }

  // Check port 5000 before starting backend to avoid EADDRINUSE crashes
  let startBackend = true;
  const port5000InUse = await checkPortOpen('127.0.0.1', 5000);
  if (port5000InUse) {
    const health = await checkBackendHealth(5000);
    if (health?.data?.service === 'broadcast-system-backend') {
      console.log('ℹ️  Broadcast System backend is already running on port 5000 (skipping duplicate backend launch).');
      if (health.data.database !== 'connected') {
        console.warn(`⚠️  Running backend reports database issue: ${health.data.error || health.data.message}`);
      }
      startBackend = false;
    } else {
      console.error('\n❌ Port 5000 is already occupied by another process (not Broadcast System backend).');
      console.error('   To inspect and free port 5000 on Windows:');
      console.error('     netstat -ano | findstr :5000');
      console.error('     taskkill /PID <PID> /F\n');
      process.exit(1);
    }
  }

  // Check port 5173 before starting frontend
  let startFrontend = true;
  const port5173InUse = await checkPortOpen('127.0.0.1', 5173);
  if (port5173InUse) {
    console.log('ℹ️  Frontend server is already listening on port 5173 (skipping duplicate frontend launch).');
    startFrontend = false;
  }

  if (!startBackend && !startFrontend) {
    console.log('\n✅ Both Backend (port 5000) and Frontend (port 5173) are already running!');
    console.log('   Open: http://localhost:5173\n');
    return;
  }

  console.log('🚀 Starting servers in this terminal... (Press Ctrl+C to stop)\n');

  const children = [];
  let shuttingDown = false;

  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n🛑 Received ${signal}. Stopping servers...`);
    for (const child of children) {
      if (!child.killed) {
        try {
          if (process.platform === 'win32') {
            spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
          } else {
            child.kill('SIGTERM');
          }
        } catch (_) {}
      }
    }
    process.exit(0);
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  if (startBackend) {
    const backendProc = spawn('node', ['server.js'], {
      cwd: backendDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });
    children.push(backendProc);
    streamWithPrefix(backendProc.stdout, '[BACKEND ]', process.stdout);
    streamWithPrefix(backendProc.stderr, '[BACKEND ]', process.stderr);

    backendProc.on('exit', (code) => {
      if (!shuttingDown) {
        console.error(`\n❌ Backend exited with code ${code}`);
        shutdown('backend-exit');
      }
    });
  }

  if (startFrontend) {
    const frontendProc = process.platform === 'win32'
      ? spawn('cmd.exe', ['/c', 'npm', 'run', 'dev', '--', '--host'], {
          cwd: frontendDir,
          stdio: ['ignore', 'pipe', 'pipe'],
          shell: false
        })
      : spawn('npm', ['run', 'dev', '--', '--host'], {
          cwd: frontendDir,
          stdio: ['ignore', 'pipe', 'pipe'],
          shell: false
        });
    children.push(frontendProc);
    streamWithPrefix(frontendProc.stdout, '[FRONTEND]', process.stdout);
    streamWithPrefix(frontendProc.stderr, '[FRONTEND]', process.stderr);

    frontendProc.on('exit', (code) => {
      if (!shuttingDown) {
        console.error(`\n❌ Frontend exited with code ${code}`);
        shutdown('frontend-exit');
      }
    });
  }
}

main();
