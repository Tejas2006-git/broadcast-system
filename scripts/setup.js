const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

function ensureBackendEnv() {
  const envPath = path.join(rootDir, 'backend', '.env');
  const examplePath = path.join(rootDir, 'backend', '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    fs.copyFileSync(examplePath, envPath);
    console.log('✅ Created backend/.env from backend/.env.example');
  }
}

function installDir(name) {
  const cwd = path.join(rootDir, name);
  console.log(`\n📦 Installing ${name} dependencies...`);
  const result = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/c', 'npm', 'install'], { cwd, stdio: 'inherit', shell: false })
    : spawnSync('npm', ['install'], { cwd, stdio: 'inherit', shell: false });
  if (result.status !== 0) {
    console.error(`\n❌ Failed to install ${name} dependencies.`);
    process.exit(result.status || 1);
  }
  console.log(`✅ ${name} dependencies installed.`);
}

console.log('====================================================');
console.log('  Smart Campus Digital Signage — Terminal Setup');
console.log('====================================================');

ensureBackendEnv();
installDir('backend');
installDir('frontend');

console.log('\n🎉 Setup complete! Run "npm start" in this folder to launch backend + frontend together.');
