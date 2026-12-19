import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'apps', 'tests', 'vendor']);
const CODE_EXTS = new Set(['.html', '.css', '.js', '.svg', '.webmanifest']);

function walkFiles(dir, { includeTests = false } = {}) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'apps' || ent.name === 'vendor') {
        continue;
      }
      if (!includeTests && ent.name === 'tests') continue;
      out.push(...walkFiles(full, { includeTests }));
    } else if (ent.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function existsExactCase(absPath) {
  const rel = path.relative(REPO_ROOT, absPath);
  if (!rel || rel.startsWith('..')) return false;
  const parts = rel.split(path.sep).filter(Boolean);
  let cur = REPO_ROOT;
  for (const part of parts) {
    let entries;
    try {
      entries = fs.readdirSync(cur);
    } catch {
      return false;
    }
    if (!entries.includes(part)) return false;
    cur = path.join(cur, part);
  }
  return true;
}

test('repository keeps .nojekyll marker at root for static GitHub Pages delivery', () => {
  assert.equal(existsExactCase(path.join(REPO_ROOT, '.nojekyll')), true);
});

test('all production HTML, CSS, JS, SVG, and WebManifest files contain zero banned purple hexes', () => {
  const bannedHexes = ['#667eea', '#764ba2', '#a855f7', '#c084fc', '#e879f9', '#818cf8', '#7c3aed', '#6366f1'];
  const files = walkFiles(REPO_ROOT).filter((f) => CODE_EXTS.has(path.extname(f)));
  assert.ok(files.length >= 30);

  for (const abs of files) {
    const content = fs.readFileSync(abs, 'utf8').toLowerCase();
    const rel = path.relative(REPO_ROOT, abs);
    for (const hex of bannedHexes) {
      assert.equal(content.includes(hex), false, `${rel} must not contain banned color ${hex}`);
    }
  }
});

test('zero root-absolute paths, exact case-sensitive asset references, and HTTPS-only external links', () => {
  const prodFiles = walkFiles(REPO_ROOT).filter((f) => CODE_EXTS.has(path.extname(f)));

  for (const abs of prodFiles) {
    const rel = path.relative(REPO_ROOT, abs);
    const ext = path.extname(abs);
    const content = fs.readFileSync(abs, 'utf8');

    // Enforce HTTPS / WSS for external URLs (ignore SVG/XML namespace URIs)
    const httpMatches = content.match(/http:\/\/[^\s"'`<>)]+/gi) || [];
    for (const url of httpMatches) {
      if (url.startsWith('http://www.w3.org/')) continue;
      if (url.startsWith('http://localhost')) continue;
      assert.fail(`${rel} contains insecure external http:// URL: ${url}`);
    }

    if (ext === '.html') {
      assert.equal(/(?:href|src)\s*=\s*["']\//i.test(content), false, `${rel} must not use root-absolute href/src`);

      const attrRe = /(?:href|src)\s*=\s*["']([^"']+)["']/gi;
      let m;
      while ((m = attrRe.exec(content)) !== null) {
        const raw = m[1].trim();
        if (
          !raw ||
          raw.startsWith('#') ||
          raw.startsWith('https://') ||
          raw.startsWith('data:') ||
          raw.startsWith('mailto:') ||
          raw.startsWith('javascript:')
        ) {
          continue;
        }
        const clean = raw.split(/[?#]/)[0];
        if (!clean) continue;
        let target = path.resolve(path.dirname(abs), clean);
        if (clean.endsWith('/') || (fs.existsSync(target) && fs.statSync(target).isDirectory())) {
          target = path.join(target, 'index.html');
        }
        assert.equal(
          existsExactCase(target),
          true,
          `${rel} references missing or case-mismatched local asset "${raw}" -> ${path.relative(REPO_ROOT, target)}`
        );
      }
    } else if (ext === '.webmanifest') {
      const manifest = JSON.parse(content);
      for (const field of ['start_url', 'scope']) {
        if (manifest[field]) {
          assert.equal(manifest[field].startsWith('/'), false, `${rel} ${field} must be relative`);
        }
      }
      if (manifest.start_url) {
        const startTarget = path.resolve(path.dirname(abs), manifest.start_url === './' ? 'index.html' : manifest.start_url);
        assert.equal(existsExactCase(startTarget), true, `${rel} start_url missing: ${manifest.start_url}`);
      }
      for (const shortcut of manifest.shortcuts || []) {
        assert.ok(shortcut.name && shortcut.url?.startsWith('./'), `${rel} needs a named relative shortcut`);
        const route = shortcut.url.split(/[?#]/)[0];
        const target = path.resolve(path.dirname(abs), route, route.endsWith('/') ? 'index.html' : '');
        const scope = path.resolve(path.dirname(abs), manifest.scope || './');
        assert.ok(target.startsWith(scope + path.sep), `${rel} shortcut outside app scope: ${shortcut.url}`);
        assert.ok(existsExactCase(target), `${rel} shortcut missing: ${shortcut.url}`);
      }
      for (const icon of manifest.icons || []) {
        if (!icon.src || icon.src.startsWith('data:') || icon.src.startsWith('https://')) continue;
        assert.equal(icon.src.startsWith('/'), false, `${rel} icon src must be relative: ${icon.src}`);
        const iconTarget = path.resolve(path.dirname(abs), icon.src.split(/[?#]/)[0]);
        assert.equal(existsExactCase(iconTarget), true, `${rel} icon missing: ${icon.src}`);
      }
    } else if (path.basename(abs) === 'sw.js') {
      const precacheRe = /['"](\.\/[^'"]*)['"]/g;
      let pm;
      while ((pm = precacheRe.exec(content)) !== null) {
        const entry = pm[1];
        if (entry === './sw.js') continue;
        const clean = entry.split(/[?#]/)[0];
        const target = clean === './'
          ? path.join(path.dirname(abs), 'index.html')
          : path.resolve(path.dirname(abs), clean);
        assert.equal(existsExactCase(target), true, `${rel} precache entry missing: ${entry}`);
      }
    }
  }
});

test('zero private keys or API secrets committed in repository source files', () => {
  const files = walkFiles(REPO_ROOT, { includeTests: true }).filter((f) => {
    const ext = path.extname(f);
    return CODE_EXTS.has(ext) || ext === '.md' || ext === '.json' || ext === '.yml' || ext === '.yaml';
  });
  const secretPatterns = [
    /AIza[0-9A-Za-z\-_]{35}/,
    /ghp_[0-9A-Za-z]{36}/,
    /AKIA[0-9A-Z]{16}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  ];
  for (const abs of files) {
    const content = fs.readFileSync(abs, 'utf8');
    const rel = path.relative(REPO_ROOT, abs);
    for (const pat of secretPatterns) {
      assert.equal(pat.test(content), false, `${rel} triggered secret pattern ${pat}`);
    }
  }
});

test('every production ES module across all apps imports cleanly in Node', async () => {
  const jsFiles = walkFiles(REPO_ROOT).filter(
    (f) => path.extname(f) === '.js' && path.basename(f) !== 'sw.js'
  );
  assert.ok(jsFiles.length >= 42);
  for (const abs of jsFiles) {
    const mod = await import(pathToFileURL(abs).href);
    assert.ok(mod, `${path.relative(REPO_ROOT, abs)} must import cleanly`);
  }
});

test('root portal integrates Goldhand & Star Core modules and links to all 24 standalone studio surfaces (16 games + 8 tools)', () => {
  const portalSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'portal.js'), 'utf8');
  assert.ok(portalSrc.includes('../games/star-core-arena/js/core/config.js'));
  assert.ok(portalSrc.includes('../games/goldhand/js/hands.js'));

  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const expectedRoutes = [
    'games/goldhand/',
    'games/goldhand/?mode=daily',
    'games/pack-forge/',
    'games/pack-forge/?mode=daily',
    'games/spire-core/',
    'games/spire-core/?mode=daily',
    'games/abyss-dome/',
    'games/abyss-dome/?mode=daily',
    'games/astra-blade/',
    'games/astra-blade/?mode=daily',
    'games/dice-forge/',
    'games/dice-forge/?mode=daily',
    'games/lucky-vault/',
    'games/lucky-vault/?mode=daily',
    'games/orbit-metro/',
    'games/orbit-metro/?mode=daily',
    'games/tactical-breach/',
    'games/tactical-breach/?mode=daily',
    'games/hexa-isle/',
    'games/hexa-isle/?mode=daily',
    'games/tile-zen/',
    'games/tile-zen/?mode=daily',
    'games/star-match/',
    'games/star-match/?mode=daily',
    'games/planet-merge/',
    'games/planet-merge/?mode=daily',
    'games/orbit-survivor/',
    'games/aegis-defense/',
    'games/star-core-arena/',
    'pdf-forge/',
    'text-forge/',
    'unit-calc/',
    'pass-vault/',
    'qr-studio/',
    'pixel-lab/',
    'camera-pwa/',
    'chroma-lab/',
  ];
  for (const route of expectedRoutes) {
    assert.ok(indexHtml.includes(route), `index.html missing studio link: ${route}`);
  }
});

test('all service workers declare CACHE_PREFIX, avoid unscoped caches.match, and precache 100% of app assets', () => {
  const swPaths = walkFiles(REPO_ROOT).filter((f) => path.basename(f) === 'sw.js');
  assert.ok(swPaths.length >= 24, `Expected at least 24 service workers (16 games + 8 tools), found ${swPaths.length}`);

  const precacheExts = new Set(['.html', '.webmanifest', '.css', '.js', '.png', '.webp', '.svg']);
  for (const swAbs of swPaths) {
    const appDir = path.dirname(swAbs);
    const relSw = path.relative(REPO_ROOT, swAbs);
    const swSrc = fs.readFileSync(swAbs, 'utf8');

    assert.ok(/\bCACHE_PREFIX\b\s*=/.test(swSrc), `${relSw} must declare CACHE_PREFIX`);
    assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, `${relSw} must not use unscoped caches.match(...)`);

    const precached = new Set();
    const re = /['"](\.\/[^'"]*)['"]/g;
    let m;
    while ((m = re.exec(swSrc)) !== null) {
      const clean = m[1].split(/[?#]/)[0];
      if (clean === './') {
        precached.add(path.join(appDir, 'index.html'));
      } else {
        precached.add(path.resolve(appDir, clean));
      }
    }

    const expectedAssets = [];
    const scanApp = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (ent.name === 'tests' || ent.name === '.git' || ent.name === 'node_modules') continue;
          scanApp(full);
        } else if (ent.isFile()) {
          if (ent.name === 'sw.js' || ent.name === 'README.md' || ent.name.endsWith('LICENSE')) continue;
          const relFromApp = path.relative(appDir, full);
          if (relFromApp === 'sw.js') continue;
          if (precacheExts.has(path.extname(ent.name))) {
            expectedAssets.push(full);
          }
        }
      }
    };
    scanApp(appDir);

    for (const asset of expectedAssets) {
      assert.equal(
        precached.has(asset),
        true,
        `${relSw} APP_SHELL is missing production asset ${path.relative(appDir, asset)}`
      );
    }
  }
});

test('ES module import graph has zero cycles, zero app-escaping imports, and zero render->engine coupling', () => {
  const jsFiles = walkFiles(REPO_ROOT)
    .filter((f) => path.extname(f) === '.js' && path.basename(f) !== 'sw.js')
    .map((f) => path.resolve(f));

  const edges = new Map();
  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  for (const abs of jsFiles) {
    const src = fs.readFileSync(abs, 'utf8');
    const deps = [];
    let m;
    while ((m = importRe.exec(src)) !== null) {
      deps.push(path.resolve(path.dirname(abs), m[1]));
    }
    edges.set(abs, deps);
  }

  const visitState = new Map();
  const cycles = [];
  const dfs = (node, stack) => {
    visitState.set(node, 1);
    stack.push(node);
    for (const dep of edges.get(node) || []) {
      if (visitState.get(dep) === 1) {
        cycles.push(stack.slice(stack.indexOf(dep)).concat(dep).map((p) => path.relative(REPO_ROOT, p)));
      } else if (!visitState.get(dep)) {
        dfs(dep, stack);
      }
    }
    stack.pop();
    visitState.set(node, 2);
  };
  for (const abs of jsFiles) {
    if (!visitState.get(abs)) dfs(abs, []);
  }
  assert.equal(cycles.length, 0, `Detected circular ES module imports: ${JSON.stringify(cycles)}`);

  const arenaRoot = path.resolve(REPO_ROOT, 'games', 'star-core-arena') + path.sep;
  const arenaRenderRoot = path.resolve(REPO_ROOT, 'games', 'star-core-arena', 'js', 'render') + path.sep;
  const arenaEngineRoot = path.resolve(REPO_ROOT, 'games', 'star-core-arena', 'js', 'engine') + path.sep;
  for (const [abs, deps] of edges.entries()) {
    if (abs.startsWith(arenaRoot)) {
      for (const dep of deps) {
        assert.equal(
          dep.startsWith(arenaRoot),
          true,
          `${path.relative(REPO_ROOT, abs)} must not escape games/star-core-arena (imported ${path.relative(REPO_ROOT, dep)})`
        );
      }
    }
    if (abs.startsWith(arenaRenderRoot)) {
      for (const dep of deps) {
        assert.equal(
          dep.startsWith(arenaEngineRoot),
          false,
          `${path.relative(REPO_ROOT, abs)} in render/ must not import from engine/ (${path.relative(REPO_ROOT, dep)})`
        );
      }
    }
  }
});

test('all production HTML avoids zoom-blocking viewport tags and production JS avoids innerHTML=""', () => {
  const files = walkFiles(REPO_ROOT).filter((f) => CODE_EXTS.has(path.extname(f)));
  for (const abs of files) {
    const ext = path.extname(abs);
    const rel = path.relative(REPO_ROOT, abs);
    const src = fs.readFileSync(abs, 'utf8');
    if (ext === '.html') {
      assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\.0)?\b/i.test(src), false, `${rel} must not block pinch zoom`);
    } else if (ext === '.js') {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(src), false, `${rel} must not clear containers via .innerHTML = ""`);
    }
  }
});

test('every game and tool requests fullscreen at launch and caches the gesture handler', () => {
  const workers = walkFiles(REPO_ROOT).filter(file => path.basename(file) === 'sw.js');
  assert.equal(workers.length, 24);
  for (const worker of workers) {
    const dir = path.dirname(worker);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.display, 'fullscreen', dir);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    const script = html.match(/<script[^>]*data-mobile="([^"]+)"[^>]*src="([^"?]+\/mobile\.js)/);
    assert.equal(script?.[1], path.basename(dir), dir);
    assert.equal(path.resolve(dir, script[2]), path.join(REPO_ROOT, 'js/mobile.js'));
    assert.ok(fs.readFileSync(worker, 'utf8').includes(script[2]), dir);
  }
});
