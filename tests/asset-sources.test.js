import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const game = 'games/battle-of-kunlun';
const ledger = JSON.parse(text(game + '/docs/asset-sources.json'));

function text(path) {
  return readFileSync(new URL(path, root), 'utf8');
}

// Scan the directories we ship. Source archives stay outside the public site.
function distributedFiles(dir) {
  const files = [];
  for (const entry of readdirSync(new URL(dir + '/', root), { withFileTypes: true })) {
    const path = dir + '/' + entry.name;
    if (entry.isDirectory()) files.push(...distributedFiles(path));
    else if (/\.(?:webp|avif|jpe?g|png|ico|svg|gif|bmp|woff2?|ttf|otf|wav|mp[34]|ogg|m4a|mid|flac|aac|webm|glb|gltf|wasm)$/i.test(path)
      || /\/art\/.*\.json$/.test(path)
      || /\/(?:fonts|vendor|audio)\//.test(path) || path === 'shared/synth.js') files.push(path);
  }
  return files;
}

test('distributed media, sound sources and vendor files have a reviewed provenance entry', () => {
  const known = new Map();
  for (const [group, item] of Object.entries(ledger)) {
    assert.ok(item.source && item.review && Object.keys(item.files).length, group);
    for (const [path, hash] of Object.entries(item.files)) {
      assert.ok(!known.has(path), 'Duplicate provenance entry for ' + path);
      known.set(path, hash);
    }
  }
  const shipped = [game, 'portal', 'shared'].flatMap(distributedFiles).sort();
  assert.deepEqual([...known.keys()].sort(), shipped, 'Review new or removed files in docs/asset-sources.json');
  for (const path of shipped) {
    const digest = createHash('sha256').update(readFileSync(new URL(path, root))).digest('hex');
    assert.equal(known.get(path), digest, 'Verify origin, notice and export for ' + path);
  }
});

test('the manual and offline shell include notices for the bundled libraries and title font', () => {
  const path = './vendor/third-party-notices.html';
  const notices = text(game + '/vendor/third-party-notices.html');
  assert.ok(text(game + '/index.html').includes('href="' + path + '"'));
  assert.ok(text(game + '/sw.js').includes("'" + path + "'"));
  const icon = notices.match(/rel="icon"[^>]*href="\.\.\/(icons\/[^"]+)"/)?.[1];
  assert.ok(icon && text(game + '/sw.js').includes("'./" + icon + "'"), 'the offline notice needs a cached icon');
  for (const file of [game + '/vendor/peerjs-LICENSE', 'portal/fonts/ofl.txt']) {
    assert.ok(notices.includes(text(file).trim().replaceAll('&', '&amp;')), file);
  }
  for (const credit of ['PeerJS 1.5.5', 'eventemitter3 4.0.7', 'peerjs-js-binarypack 2.1.0',
    'sdp 3.2.0', 'webrtc-adapter 9.0.1', 'Adobe', 'SIL OPEN FONT LICENSE']) {
    assert.ok(notices.includes(credit), credit);
  }
});
