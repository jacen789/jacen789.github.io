import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { syncWebBundle } from './sync-web.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_ROOT = path.resolve(__dirname, '..');

const platform = process.argv[2];
if (platform !== 'android' && platform !== 'ios') {
  console.error('Usage: node scripts/prepare.mjs <android|ios>');
  process.exit(1);
}

function run(cmd, args) {
  console.log(`[prepare:${platform}] $ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: MOBILE_ROOT, stdio: 'inherit' });
}

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

// 1. Sync latest game files from games/star-core-arena/ -> www/
syncWebBundle();

// 2. Add native platform if not yet scaffolded
const platformDir = path.join(MOBILE_ROOT, platform);
if (!fs.existsSync(platformDir)) {
  run(npxCmd, ['cap', 'add', platform]);
}

// 3. Generate native icons & splash screens
run(npxCmd, [
  'capacitor-assets',
  'generate',
  `--${platform}`,
  '--iconBackgroundColor',
  '#070c14',
  '--splashBackgroundColor',
  '#070c14',
]);

// 4. Patch native manifest / activity / plist / gradle / signing settings
run(process.execPath, ['scripts/configure-native.mjs', platform]);

// 5. Sync web assets into native project
run(npxCmd, ['cap', 'sync', platform]);

console.log(`[prepare:${platform}] Ready.`);
