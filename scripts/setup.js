const { spawnSync } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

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

installDir('backend');
installDir('frontend');

console.log('\n🎉 Setup complete! Run "npm start" in this folder to launch backend + frontend together.');
