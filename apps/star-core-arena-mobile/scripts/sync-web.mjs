import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(MOBILE_ROOT, '..', '..');
const GAME_SRC = path.join(REPO_ROOT, 'games', 'star-core-arena');
const WWW_DIR = path.join(MOBILE_ROOT, 'www');

export function readGameVersion() {
  const configPath = path.join(GAME_SRC, 'js', 'core', 'config.js');
  const content = fs.readFileSync(configPath, 'utf8');
  const match = content.match(/export\s+const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
  if (!match) {
    throw new Error(`Could not locate APP_VERSION in ${configPath}`);
  }
  return match[1].trim();
}

export function syncWebBundle() {
  const version = readGameVersion();
  fs.rmSync(WWW_DIR, { recursive: true, force: true });
  fs.mkdirSync(WWW_DIR, { recursive: true });

  fs.cpSync(GAME_SRC, WWW_DIR, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(GAME_SRC, src);
      if (!rel) return true;
      const parts = rel.split(path.sep);
      if (parts.includes('tests') || parts.includes('.DS_Store')) return false;
      if (rel === 'README.md' || rel === 'sw.js') return false;
      return true;
    },
  });

  const requiredFiles = [
    path.join(WWW_DIR, 'index.html'),
    path.join(WWW_DIR, 'js', 'main.js'),
    path.join(WWW_DIR, 'vendor', 'peerjs-1.5.5.min.js'),
  ];
  for (const file of requiredFiles) {
    if (!fs.existsSync(file)) {
      throw new Error(`Missing required synced web asset: ${file}`);
    }
  }

  console.log(`[sync-web] Synced Star Core Arena v${version} -> ${path.relative(REPO_ROOT, WWW_DIR)}`);
  return version;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  syncWebBundle();
}
