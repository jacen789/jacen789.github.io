import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { syncProgress } from '../portal/js/portal-records.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'apps', 'vendor']);
const CODE_EXTS = new Set(['.html', '.css', '.js', '.svg', '.webmanifest']);

function walkFiles(dir, { includeTests = false } = {}) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (IGNORED_DIRS.has(ent.name)) {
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

test('portal keeps its established color palette', () => {
  const bannedHexes = ['#667eea', '#764ba2', '#a855f7', '#c084fc', '#e879f9', '#818cf8', '#7c3aed', '#6366f1'];
  const files = ['index.html', '404.html', 'manifest.webmanifest', 'portal/css/portal.css']
    .map(rel => path.join(REPO_ROOT, rel));
  files.push(...walkFiles(path.join(REPO_ROOT, 'portal', 'js')).filter(file => path.basename(file).startsWith('portal')));
  files.push(...walkFiles(path.join(REPO_ROOT, 'portal', 'icons')).filter(file => file.endsWith('.svg')));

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
      for (const handler of manifest.file_handlers || []) {
        assert.ok(handler.action?.startsWith('./'), `${rel} file_handler action must be relative: ${handler.action}`);
        const route = handler.action.split(/[?#]/)[0];
        const target = path.resolve(path.dirname(abs), route, route.endsWith('/') ? 'index.html' : '');
        const scope = path.resolve(path.dirname(abs), manifest.scope || './');
        assert.ok(target.startsWith(scope + path.sep), `${rel} file_handler outside app scope: ${handler.action}`);
        assert.ok(existsExactCase(target), `${rel} file_handler action missing: ${handler.action}`);
        assert.ok(handler.accept && Object.keys(handler.accept).length > 0, `${rel} file_handler requires accept map`);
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

// Browser bundles and backend code run in their own environments.
function isSourceModule(file) {
  const parts = path.relative(REPO_ROOT, file).split(path.sep);
  return file.endsWith('.js') && path.basename(file) !== 'sw.js' &&
    !parts.includes('dist') && !parts.includes('backend');
}

test('shared logic and game engines import cleanly in Node', async () => {
  const jsFiles = walkFiles(REPO_ROOT).filter(file => isSourceModule(file) &&
    (path.basename(file) === 'engine.js' || file.startsWith(path.join(REPO_ROOT, 'shared') + path.sep)));
  assert.ok(jsFiles.length);
  for (const abs of jsFiles) {
    const mod = await import(pathToFileURL(abs).href);
    assert.ok(mod, `${path.relative(REPO_ROOT, abs)} must import cleanly`);
  }
});

function appDirectories() {
  return walkFiles(REPO_ROOT).filter(file => {
    const route = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    return /^(?:games|tools)\/[^/]+\/index\.html$/.test(route);
  }).map(file => path.dirname(file));
}

function supportsOffline(dir) {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  return !/<meta name="network-mode" content="online"/.test(html);
}

test('the page, manifest and offline shortcuts lead to the same game', () => {
  const portalSrc = fs.readFileSync(path.join(REPO_ROOT, 'portal', 'js', 'portal.js'), 'utf8');
  assert.ok(portalSrc.includes("import('./portal-map-preview.js"), 'Load the map on demand');
  const previewSrc = fs.readFileSync(path.join(REPO_ROOT, 'portal', 'js', 'portal-map-preview.js'), 'utf8');
  const diagramSrc = fs.readFileSync(path.join(REPO_ROOT, 'shared', 'kunlun-diagram.js'), 'utf8');
  // The portal imports pinned modules. The game bundles exactly the same sources.
  const dir = path.join(REPO_ROOT, 'games', 'battle-of-kunlun');
  const arena = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.doesNotMatch(arena, /type="importmap"/);
  const { inputs } = JSON.parse(fs.readFileSync(path.join(dir, 'dist/build.json'), 'utf8'));
  for (const [src, name, prefix] of [
    [previewSrc, 'kunlun-diagram.js', '../../shared/'],
    [diagramSrc, 'kunlun-map.js', './'],
  ]) {
    const file = '../../shared/' + name;
    assert.equal(inputs[file], digest(path.join(dir, file)), 'Bundle must use the shared map ' + file);
    const url = prefix + name + '?v=';
    assert.ok(src.includes("'" + url) || src.includes('"' + url), 'Missing version on portal map ' + url);
  }

  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('href="./archive.html"'));
  const archive = fs.readFileSync(path.join(REPO_ROOT, 'archive.html'), 'utf8');
  assert.ok(archive.includes('href="./index.html"'));
  const links = new Set([...indexHtml.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)].map(m => m[1]));
  const dirs = appDirectories();
  assert.ok(dirs.length > 0);
  for (const dir of dirs) {
    const route = './' + path.relative(REPO_ROOT, dir).split(path.sep).join('/') + '/';
    assert.ok(links.has(route), `Missing portal link: ${route}`);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8'));
    for (const shortcut of manifest.shortcuts ?? []) {
      assert.ok(links.has(route + shortcut.url.slice(2)), 'Missing shortcut ' + shortcut.url);
    }
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifest.webmanifest'), 'utf8'));
  for (const { url } of manifest.shortcuts) assert.ok(links.has(url), url);
  assert.deepEqual(dirs.map(dir => path.relative(REPO_ROOT, dir).split(path.sep).join('/')), ['games/battle-of-kunlun']);
  const legacy = fs.readFileSync(path.join(dirs[0], 'classic.html'), 'utf8');
  assert.ok(legacy.includes("location.replace('./' + location.search + location.hash)"));
  assert.doesNotMatch(legacy, /<script[^>]+src|<canvas|<iframe/);
});

function digest(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

test('the published bundle, source inputs and offline media revisions are current', () => {
  const dir = path.join(REPO_ROOT, 'games/battle-of-kunlun');
  const record = JSON.parse(fs.readFileSync(path.join(dir, 'dist/build.json'), 'utf8'));
  const config = fs.readFileSync(path.join(dir, 'js/core/config.js'), 'utf8');
  const worker = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  assert.ok(config.includes("APP_VERSION = '" + record.release + "'"));
  assert.equal(worker.match(/CACHE_NAME = .*\}v(\d+)/)?.[1], record.release);
  assert.equal(record.esbuild, JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'))).devDependencies.esbuild);
  for (const [file, expected] of Object.entries({ ...record.inputs, ...record.outputs })) {
    assert.equal(digest(path.join(dir, file)), expected, file + ' changed, run npm run build:game');
  }
  const assets = [...worker.matchAll(/'(\.\/(?:art|audio)\/[^']+)': \['([a-f0-9]{64})', (\d+)\]/g)];
  const scripts = Object.keys(record.outputs).filter(name => name.startsWith('dist/js/'));
  assert.ok(scripts.some(name => name.startsWith('dist/js/activities-')));
  for (const name of scripts) assert.ok(worker.includes("'./" + name + "'"), 'Offline module ' + name);
  for (const file of ['dist/app.css', ...scripts]) {
    const suffix = ['dist/app.css', 'dist/js/app.js'].includes(file) ? '?v=' + record.release : '';
    const key = './' + file + suffix;
    assert.ok(worker.includes(`'${key}': '${record.outputs[file]}'`), 'Stale bundle digest ' + file);
    if (suffix) assert.ok(fs.readFileSync(path.join(dir, 'index.html'), 'utf8').includes('"' + key + '"'));
  }
  const urls = ['dist/app.css', ...scripts, 'index.html'].map(name => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n');
  const paths = new Set(assets.map(m => m[1]));
  for (const name of ['art', 'audio']) {
    for (const file of walkFiles(path.join(dir, name))) {
      const item = './' + path.relative(dir, file).split(path.sep).join('/');
      assert.ok(paths.has(item), 'Missing offline asset ' + item);
    }
  }
  for (const [, file, hash, bytes] of assets) {
    assert.equal(fs.statSync(path.join(dir, file)).size, Number(bytes), 'Stale media size ' + file);
    assert.equal(digest(path.join(dir, file)), hash, file + ' changed, run npm run build:game');
    assert.ok(urls.includes(file.slice(1) + '?v=' + hash.slice(0, 16)), 'Missing content URL for ' + file);
  }
});

// Follow startup dependencies only. Dynamic imports and optional media may load later.
function startupAssets(dir) {
  const assets = new Set(['index.html', 'manifest.webmanifest'].map(name => path.join(dir, name)));
  const classic = path.join(dir, 'classic.html');
  if (fs.existsSync(classic)) assets.add(classic);
  for (const file of assets) {
    if (!file.endsWith('.html')) continue;
    const html = fs.readFileSync(file, 'utf8');
    for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
      if (/^<link/i.test(tag) && !/rel=["']stylesheet["']/i.test(tag)) continue;
      const src = tag.match(/\b(?:src|href)=["']([^"'?#]+)/i)?.[1];
      if (src && !src.startsWith('https://')) assets.add(path.resolve(dir, src));
    }
  }
  for (const file of assets) {
    if (!/\.m?js$/.test(file)) continue;
    const code = fs.readFileSync(file, 'utf8');
    for (const [, dep] of code.matchAll(/\b(?:import|export)\s+(?:[^'";]*?\s+from\s*)?['"](\.[^'"?#]+)/g)) {
      assets.add(path.resolve(path.dirname(file), dep));
    }
    // Workers resolve their own imports outside the document's import map.
    for (const [, src] of code.matchAll(/new Worker\(new URL\(['"](\.[^'"?#]+)/g)) {
      assets.add(path.resolve(path.dirname(file), src));
    }
  }
  return assets;
}

test('service workers scope caches and precache the startup dependencies', () => {
  const portal = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const swPaths = appDirectories().filter(supportsOffline).map(dir => path.join(dir, 'sw.js'));
  for (const swAbs of swPaths) {
    const appDir = path.dirname(swAbs);
    const relSw = path.relative(REPO_ROOT, swAbs);
    const swSrc = fs.readFileSync(swAbs, 'utf8');

    assert.ok(/\bCACHE_PREFIX\b\s*=/.test(swSrc), `${relSw} must declare CACHE_PREFIX`);
    assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, `${relSw} must not use unscoped caches.match(...)`);

    const slug = path.basename(appDir);
    const version = swSrc.match(/CACHE_NAME\s*=\s*`\$\{CACHE_PREFIX\}v(\d+)`/)?.[1];
    assert.ok(version, relSw);
    const card = portal.match(new RegExp('<article[^>]*id="' + slug + '"[^>]*>'))?.[0];
    assert.ok(card?.includes('data-release="' + version + '"'), `Outdated portal cache version for ${slug}`);
    // Verify the launch document and all its versioned dependencies.
    // Pinning a past release number in each work lets the two pages drift.
    const file = path.join(appDir, 'index.html');
    const html = fs.readFileSync(file, 'utf8');
    const bundled = fs.existsSync(path.join(appDir, 'dist/build.json'));
    const script = bundled ? './dist/js/app.js' : './js/app.js';
    assert.ok(html.includes('<script type="module" src="' + script + '?v=' + version + '">'),
      'Outdated startup script for ' + slug);
    const styles = [...html.matchAll(/href="(?:\.\/)?(?:css|dist)\/([^"]+\.css)([^"]*)"/g)];
    assert.ok(styles.length, 'Missing local stylesheet for ' + slug);
    for (const [, name, query] of styles) {
      assert.equal(query, '?v=' + version, 'Outdated stylesheet ' + slug + '/' + name);
    }
    for (const [, json] of html.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)) {
      const { imports } = JSON.parse(json);
      for (const [name, url] of Object.entries(imports)) {
        assert.ok(fs.existsSync(path.resolve(appDir, name)), 'Missing import ' + name);
        assert.equal(url.split('?')[0], name, 'Versioned imports must keep their offline path');
        assert.match(url, /\?v=\d+$/, 'Missing version for ' + name);
        if (name.startsWith('./js/')) {
          assert.equal(url, name + '?v=' + version, 'Outdated game module ' + name);
        }
      }
    }

    const precached = new Set();
    const re = /['"](\.{1,2}\/[^'"]*)['"]/g;
    let m;
    while ((m = re.exec(swSrc)) !== null) {
      const clean = m[1].split(/[?#]/)[0];
      if (clean === './') {
        precached.add(path.join(appDir, 'index.html'));
      } else {
        precached.add(path.resolve(appDir, clean));
      }
    }

    for (const asset of startupAssets(appDir)) {
      assert.equal(
        precached.has(asset),
        true,
        `${relSw} APP_SHELL is missing startup asset ${path.relative(appDir, asset)}`
      );
    }
  }
});

test('ES module import graph has zero cycles, explicit shared dependencies, and zero render->engine coupling', () => {
  const jsFiles = walkFiles(REPO_ROOT)
    .filter(isSourceModule)
    .map((f) => path.resolve(f));

  const edges = new Map();
  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  for (const abs of jsFiles) {
    const src = fs.readFileSync(abs, 'utf8');
    const deps = [];
    const parts = path.relative(REPO_ROOT, abs).split(path.sep);
    const owner = parts.slice(0, ['games', 'tools'].includes(parts[0]) ? 2 : 1);
    const allowed = [path.join(REPO_ROOT, ...owner), path.join(REPO_ROOT, 'shared')];
    const imports = [...src.matchAll(importRe), ...src.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]/g)];
    for (const m of imports) {
      const dep = path.resolve(path.dirname(abs), m[1].split(/[?#]/)[0]);
      assert.ok(allowed.some(root => dep.startsWith(root + path.sep)),
        `Cross-module import: ${parts.join('/')} → ${m[1]}`);
      assert.ok(existsExactCase(dep), `${parts.join('/')} imports missing module ${m[1]}`);
      deps.push(dep);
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

  const arenaRoot = path.resolve(REPO_ROOT, 'games', 'battle-of-kunlun') + path.sep;
  const arenaRenderRoot = path.resolve(REPO_ROOT, 'games', 'battle-of-kunlun', 'js', 'render') + path.sep;
  const arenaEngineRoot = path.resolve(REPO_ROOT, 'games', 'battle-of-kunlun', 'js', 'engine') + path.sep;
  for (const [abs, deps] of edges.entries()) {
    if (abs.startsWith(arenaRoot)) {
      for (const dep of deps) {
        assert.equal(
          dep.startsWith(arenaRoot) || dep.startsWith(path.join(REPO_ROOT, 'shared') + path.sep),
          true,
          `${path.relative(REPO_ROOT, abs)} may only import from the arena or shared modules (imported ${path.relative(REPO_ROOT, dep)})`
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

test('the game uses one screen controller and declares its landscape gate', () => {
  const privateScreenApi = /\b(?:webkit|moz)?[Rr]equestFull[Ss]creen\b|\b(?:webkit)?[Ee]xitFullscreen\b|\bmozCancelFullScreen\b|\borientation\s*\??\.\s*lock\b/;
  for (const dir of appDirectories()) {
    const worker = path.join(dir, 'sw.js');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8'));
    const game = path.relative(REPO_ROOT, dir).startsWith('games' + path.sep);
    assert.equal(manifest.display, game ? 'fullscreen' : 'standalone', dir);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    const script = html.match(/<script[^>]*data-mobile="([^"]+)"[^>]*src="([^"?]+\/mobile\.js)/);
    assert.equal(script?.[1], path.basename(dir), dir);
    const direction = script[0].match(/data-orientation="([^"]+)"/)?.[1] || 'landscape';
    assert.equal(direction, 'landscape', dir);
    assert.match(html, /<dialog data-landscape-only closedby="none"/);
    assert.equal(manifest.orientation, direction, dir);
    assert.equal(path.resolve(dir, script[2]), path.join(REPO_ROOT, 'shared/mobile.js'));
    assert.ok(/\bdata-screen-slot\b/.test(html), `${dir}/index.html must declare a data-screen-slot for single-entry screen controls`);
    if (supportsOffline(dir)) assert.ok(fs.readFileSync(worker, 'utf8').includes(script[2]), dir);
    for (const file of walkFiles(dir)) {
      if (!file.endsWith('.js') || file.includes(`${path.sep}vendor${path.sep}`)) continue;
      const src = fs.readFileSync(file, 'utf8');
      assert.equal(
        privateScreenApi.test(src),
        false,
        `${path.relative(REPO_ROOT, file)} must delegate fullscreen/orientation control to shared/mobile.js instead of calling browser APIs directly`
      );
    }
  }
});

test('project paths, HTML selectors and JS declarations follow repository naming rules', () => {
  const word = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const reserved = new Set(['AGENTS.md', 'CLAUDE.md', 'README.md', 'LICENSE']);
  const violations = new Set();
  for (const file of walkFiles(REPO_ROOT, { includeTests: true })) {
    const relative = path.relative(REPO_ROOT, file);
    for (const part of relative.split(path.sep)) {
      if (!reserved.has(part) && !part.replace(/^\./, '').split('.').every(token => word.test(token))) {
        violations.add(relative);
      }
    }
    if (file.endsWith('.html')) {
      const html = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      for (const [, attribute, , value] of html.matchAll(/\s(id|class)=(["'])(.*?)\2/g)) {
        for (const token of value.trim().split(/\s+/)) {
          const parts = attribute === 'class' ? token.split('--') : [token];
          if (token && (parts.length > 2 || !parts.every(part => word.test(part)))) violations.add(relative + ' ' + token);
        }
      }
    }
    // Generated identifiers are minified. Check the source and the build script.
    if (/\.m?js$/.test(file) && !relative.split(path.sep).includes('dist')) {
      const source = fs.readFileSync(file, 'utf8');
      for (const [, kind, name] of source.matchAll(/^(?:export )?(?:default )?(?:async )?(function|class) ([$\w]+)/gm)) {
        const pattern = kind === 'class' ? /^[A-Z][A-Za-z0-9]*$/ : /^_?[a-z][A-Za-z0-9]*$/;
        if (!pattern.test(name)) violations.add(relative + ' ' + name);
      }
    }
  }
  assert.deepEqual([...violations], []);
});

test('portal stat IDs use the work directory name and match record updates', (t) => {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const ids = [...html.matchAll(/\bid="(stat-[a-z0-9-]+)"/g)].map(match => match[1]);
  assert.ok(ids.length);
  assert.equal(ids.length, new Set(ids).size);
  // Test the real lookup, including IDs assembled from the work directory.
  const previous = globalThis.document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const requested = new Set();
  globalThis.document = { getElementById(id) { requested.add(id); } };
  syncProgress();
  assert.deepEqual(new Set(ids), requested);
  for (const id of ids) {
    const slug = id.replace(/^stat-/, '');
    const page = 'index.html';
    assert.ok(['games', 'tools'].some(dir => fs.existsSync(path.join(REPO_ROOT, dir, slug, page))), id);
  }
});

test('Markdown documents have descriptive filenames, one title and valid local links', () => {
  const entryNames = new Set(['README.md', 'AGENTS.md', 'CLAUDE.md']);
  for (const file of walkFiles(REPO_ROOT, { includeTests: true })) {
    if (!file.endsWith('.md')) continue;
    const name = path.basename(file);
    if (!entryNames.has(name)) assert.match(name, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+\.md$/, file);
    const markdown = fs.readFileSync(file, 'utf8').replace(/^```.*?^```/gms, '');
    assert.equal(markdown.match(/^# +\S/gm)?.length, 1, file);
    for (const [, href] of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:[a-z]+:|\/\/)/i.test(href)) continue;
      const [relative, fragment] = href.split('#');
      const target = relative ? path.resolve(path.dirname(file), decodeURIComponent(relative)) : file;
      assert.ok(existsExactCase(target), file + ' → ' + href);
      if (!fragment || !target.endsWith('.md')) continue;
      const headings = fs.readFileSync(target, 'utf8').matchAll(/^#{1,6} +(.+)$/gm);
      const anchors = Array.from(headings, ([, title]) => title.trim().toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-'));
      assert.ok(anchors.includes(decodeURIComponent(fragment)), file + ' → ' + href);
    }
  }
});

test('every published work maintains a complete specification README and indexes any docs/ sub-specs', () => {
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'docs/work-spec-template.md')), 'docs/work-spec-template.md must exist');
  const requiredDimensions = [
    { name: 'product/non-goals', pattern: /产品定位|非目标/ },
    { name: 'rules/task', pattern: /规则|数值|玩法|任务|算法/ },
    { name: 'interaction/viewport', pattern: /交互|状态机|视口|操控/ },
    { name: 'visual/audio', pattern: /美术|音频|视觉/ },
    { name: 'architecture/verification', pattern: /架构|数据|实现|测试|验证|验收/ },
  ];

  for (const dir of appDirectories()) {
    const rel = path.relative(REPO_ROOT, dir).split(path.sep).join('/');
    const readmePath = path.join(dir, 'README.md');
    assert.ok(fs.existsSync(readmePath), `${rel} must maintain a README.md specification`);
    const content = fs.readFileSync(readmePath, 'utf8').replace(/^```.*?^```/gms, '');
    const h2Headings = [...content.matchAll(/^## +(.+)$/gm)].map(([, title]) => title.trim());
    assert.ok(h2Headings.length >= 5, `${rel}/README.md must cover at least 5 core spec sections (found ${h2Headings.length})`);
    const headingBlob = h2Headings.join('\n');
    for (const dim of requiredDimensions) {
      assert.match(headingBlob, dim.pattern, `${rel}/README.md missing ${dim.name} section`);
    }
    assert.match(content, /明确不做|Non-Goals/, `${rel}/README.md must explicitly define Non-Goals`);
    assert.match(content, /data-screen-slot/, `${rel}/README.md must document single-entry screen-mode slot`);
    assert.match(content, /npm run test:pages/, `${rel}/README.md must document browser regression command`);

    // Keep specs focused on design intent & invariants instead of brittle implementation snapshots
    const specFiles = [readmePath];
    const subDocsDir = path.join(dir, 'docs');
    if (fs.existsSync(subDocsDir)) {
      for (const entry of fs.readdirSync(subDocsDir)) {
        if (!entry.endsWith('.md')) continue;
        assert.ok(content.includes(`docs/${entry}`), `${rel}/README.md must index sub-spec docs/${entry}`);
        specFiles.push(path.join(subDocsDir, entry));
      }
    }
    for (const specPath of specFiles) {
      const specRel = path.relative(REPO_ROOT, specPath).split(path.sep).join('/');
      const body = fs.readFileSync(specPath, 'utf8').replace(/^```.*?^```/gms, '');
      const hexMatches = body.match(/#[0-9a-fA-F]{6}\b/g) || [];
      assert.equal(hexMatches.length, 0, `${specRel} should describe semantic color roles rather than hard-coding Hex values (${hexMatches.join(', ')})`);
      assert.equal(/\d+\s*项测试/.test(body), false, `${specRel} must not hard-code brittle test case counts`);
      assert.equal(/\([a-z0-9-]+-v\d+\)/.test(body), false, `${specRel} must not hard-code brittle Service Worker cache versions`);
    }
  }
});

test('published works have distinct routes, a local app entry and a working return path', () => {
  const routes = appDirectories().map(dir => path.relative(REPO_ROOT, dir).split(path.sep).join('/'));
  const portal = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const archive = fs.readFileSync(path.join(REPO_ROOT, 'archive.html'), 'utf8');
  assert.ok(!archive.includes('class="card-link"'), 'All works must appear directly on the portal');
  const cards = [...portal.matchAll(/<a\b[^>]*class="card-link"[^>]*href="\.\/([^"]+)\/"/g)];
  assert.deepEqual(cards.map(match => match[1]).sort(), routes.sort());
  for (const [, attrs, body] of portal.matchAll(/<article class="card"([^>]*)>([\s\S]*?)<\/article>/g)) {
    const slug = body.match(/class="card-link" href="\.\/(?:games|tools)\/([^/]+)\/"/)?.[1];
    assert.equal(attrs.match(/\sid="([^"]+)"/)?.[1], slug, slug);
  }
  const slugs = routes.map(route => route.split('/')[1]);
  assert.equal(new Set(slugs).size, routes.length, 'mobile layout and portal IDs require unique work names');
  for (const entry of fs.readdirSync(REPO_ROOT)) {
    assert.ok(!fs.existsSync(path.join(REPO_ROOT, entry, 'index.html')) ||
      !fs.existsSync(path.join(REPO_ROOT, entry, 'manifest.webmanifest')), 'Unexpected root work: ' + entry);
  }
  for (const route of routes) {
    const dir = path.join(REPO_ROOT, route);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    assert.match(html, /<script\b[^>]*src="(?:\.\/)?(?:dist\/)?js\/app\.js(?:\?[^"]*)?"/, route);
    assert.match(html, /href="\.\.\/\.\.\/index\.html"/, route);
  }
});

test('Less is More guardrails: single-source shared primitives and zero duplicate CSS resets', () => {
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
  const jsFiles = walkFiles(REPO_ROOT).filter(isSourceModule);
  const violations = [];

  for (const abs of jsFiles) {
    const rel = path.relative(REPO_ROOT, abs).split(path.sep).join('/');
    const code = stripComments(fs.readFileSync(abs, 'utf8'));
    if (rel !== 'shared/game-storage.js' && /\blocalStorage\b/.test(code)) {
      violations.push(`${rel}: raw localStorage (use shared/game-storage.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /\bserviceWorker\??\.register\s*\(/.test(code)) {
      violations.push(`${rel}: manual serviceWorker.register (use shared/app-kit.js)`);
    }
    if (rel !== 'shared/rng.js' && /\+\s*0x6d2b79f5\b/.test(code)) {
      violations.push(`${rel}: hand-rolled Mulberry32 (use shared/rng.js)`);
    }
    if (!['shared/app-kit.js', 'shared/dialog.js'].includes(rel) && /\b(closedBy|commandForElement)\b/.test(code)) {
      violations.push(`${rel}: inline dialog fallback (use shared/app-kit.js or shared/dialog.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /\bnavigator\.clipboard\??\.writeText\b/.test(code)) {
      violations.push(`${rel}: direct clipboard.writeText (use copyText from shared/app-kit.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /\bnavigator\.share\s*\(/.test(code)) {
      violations.push(`${rel}: raw navigator.share (use shareContent from shared/app-kit.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /\bmatchMedia\??\.\(\s*['"]\(prefers-reduced-motion/.test(code)) {
      violations.push(`${rel}: inline reduced-motion query (use shared/app-kit.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /\bfunction\s+(?:el|createEl|makeEl)\s*\(/.test(code)) {
      violations.push(`${rel}: duplicate DOM builder helper (use el from shared/app-kit.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /\bfunction\s+svgEl\s*\(/.test(code)) {
      violations.push(`${rel}: duplicate svgEl helper (use svgEl from shared/app-kit.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /(?:\bfunction\s+(?:clamp|lerp)\s*\(|\bconst\s+(?:clamp|lerp)\s*=\s*\()/.test(code)) {
      violations.push(`${rel}: duplicate clamp/lerp helper (use clamp/lerp from shared/app-kit.js)`);
    }
    if (rel !== 'shared/app-kit.js' && /\bfunction\s+(?:openDialogSafe|closeDialogSafe)\s*\(/.test(code)) {
      violations.push(`${rel}: duplicate dialog open/close wrapper (use openDialog/closeDialog from shared/app-kit.js)`);
    }
    if (rel !== 'shared/canvas-path.js' && /\bfunction\s+(?:roundedRectPath|roundRectPath|drawRoundedRect|traceRoundRect)\s*\(/.test(code)) {
      violations.push(`${rel}: duplicate rounded-rect path helper (use roundedRectPath from shared/canvas-path.js)`);
    }
    if (rel.startsWith('games/') && /\bnew\s+(?:window\.)?(?:AudioContext|webkitAudioContext)\b/.test(code)) {
      violations.push(`${rel}: raw AudioContext instantiation in game (extend Synth from shared/synth.js)`);
    }
    if (rel !== 'shared/synth.js' && /\.(?:tone|noise|arp)\s*\([^)]*\{[^}]*\b(?:vol|spacing|stepMs)\s*:/.test(code)) {
      violations.push(`${rel}: non-canonical Synth option key (use gain/step/filterType/filterFreq from shared/synth.js)`);
    }
  }

  const cssFiles = walkFiles(REPO_ROOT).filter((f) => f.endsWith('.css') && !f.startsWith(path.join(REPO_ROOT, 'shared') + path.sep));
  for (const abs of cssFiles) {
    const rel = path.relative(REPO_ROOT, abs).split(path.sep).join('/');
    const css = fs.readFileSync(abs, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (/box-sizing:\s*border-box/.test(css)) {
      violations.push(`${rel}: duplicate box-sizing reset (inherited from shared/fx.css)`);
    }
    if (/::-webkit-scrollbar/.test(css) || /@supports\s+not\s*\(\s*scrollbar-color/.test(css)) {
      violations.push(`${rel}: duplicate scrollbar fallback (provided by shared/fx.css)`);
    }
    if (/-webkit-backdrop-filter/.test(css)) {
      violations.push(`${rel}: obsolete -webkit-backdrop-filter prefix`);
    }
    if (/@starting-style\b/.test(css)) {
      violations.push(`${rel}: duplicate dialog @starting-style (provided by shared/fx.css)`);
    }
    if (/^[ \t]*(?:\[hidden\](?::not\(\[hidden="until-found"\]\))?|\.[a-z0-9_-]+\[hidden\]|&\[hidden\])\s*\{\s*display:\s*none(?:\s*!important)?\s*;?\s*\}/m.test(css)) {
      violations.push(`${rel}: duplicate [hidden] display:none rule (provided by shared/fx.css)`);
    }
    if (/@supports[^{]*\{\s*\}/.test(css)) {
      violations.push(`${rel}: empty @supports block`);
    }
    if (/\.(?:[a-z]+-)?sr-only\s*\{/.test(css)) {
      violations.push(`${rel}: duplicate .sr-only rule (provided by shared/fx.css)`);
    }
    if (/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{\s*\*\s*,\s*\*::before\s*,\s*\*::after\s*\{\s*(?:animation|transition)-duration/i.test(css)) {
      violations.push(`${rel}: duplicate global prefers-reduced-motion animation reset (provided by shared/fx.css)`);
    }
    if (/^[ \t]*dialog:modal\s*\{\s*(?:margin:\s*auto;\s*)?overscroll-behavior:\s*contain;?\s*\}/m.test(css)) {
      violations.push(`${rel}: duplicate dialog:modal overscroll rule (provided by shared/fx.css)`);
    }
  }

  const htmlFiles = walkFiles(REPO_ROOT).filter((f) => f.endsWith('.html'));
  for (const abs of htmlFiles) {
    const rel = path.relative(REPO_ROOT, abs).split(path.sep).join('/');
    const html = fs.readFileSync(abs, 'utf8');
    if (/<dialog\b[^>]*(?:\brole=["']dialog["']|\baria-modal=)/i.test(html)) {
      violations.push(`${rel}: redundant role="dialog" or aria-modal on native <dialog>`);
    }
  }

  assert.deepEqual(violations, []);
});

test('offline service workers precache all direct and transitive shared dependencies', () => {
  const missing = [];
  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"?#]+\.js)(?:\?[^'"]*)?['"]|import\(\s*['"]([^'"?#]+\.js)(?:\?[^'"]*)?['"]\s*\)/g;

  for (const appDir of appDirectories()) {
    const swPath = path.join(appDir, 'sw.js');
    if (!fs.existsSync(swPath)) continue;
    const sw = fs.readFileSync(swPath, 'utf8');
    const precached = new Set(
      [...sw.matchAll(/['"]([^'"]+)['"]/g)].map((m) => path.resolve(appDir, m[1].split(/[?#]/)[0])),
    );

    const record = path.join(appDir, 'dist/build.json');
    const bundled = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, 'utf8')).inputs : {};
    const needed = new Set();
    const queue = [];

    // 1. HTML-linked stylesheets and scripts pointing into shared/
    const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
    for (const [, href] of html.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
      const clean = href.split(/[?#]/)[0];
      if (!clean || /^(?:https?:|data:|mailto:|#)/i.test(clean)) continue;
      const target = path.resolve(appDir, clean);
      if (target.startsWith(path.join(REPO_ROOT, 'shared') + path.sep)) {
        needed.add(target);
        if (target.endsWith('.js')) queue.push(target);
      }
    }

    // 2. All local JS modules in the work + transitive imports into shared/
    const visited = new Set();
    for (const jsFile of walkFiles(appDir).filter((f) => f.endsWith('.js') && path.basename(f) !== 'sw.js')) {
      queue.push(jsFile);
    }
    while (queue.length > 0) {
      const cur = queue.pop();
      if (visited.has(cur) || !fs.existsSync(cur)) continue;
      visited.add(cur);
      const src = fs.readFileSync(cur, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
      for (const m of src.matchAll(importRe)) {
        const spec = m[1] || m[2];
        if (!spec || (!spec.startsWith('./') && !spec.startsWith('../'))) continue;
        const target = path.resolve(path.dirname(cur), spec);
        if (target.startsWith(path.join(REPO_ROOT, 'shared') + path.sep)) {
          needed.add(target);
          queue.push(target);
        }
      }
    }

    const relApp = path.relative(REPO_ROOT, appDir).split(path.sep).join('/');
    for (const dep of needed) {
      if (!precached.has(dep)) {
        const input = path.relative(appDir, dep).split(path.sep).join('/');
        if (bundled[input] && bundled[input] === digest(dep) && precached.has(path.join(appDir, 'dist/js/app.js'))) continue;
        const relDep = path.relative(REPO_ROOT, dep).split(path.sep).join('/');
        missing.push(`${relApp}/sw.js missing ${relDep}`);
      }
    }
  }

  assert.deepEqual(missing, []);
});

