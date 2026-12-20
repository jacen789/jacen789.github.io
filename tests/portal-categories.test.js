import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CATALOG, categoryCounts } from '../portal/js/portal-categories.js';

function cardSlugs(type) {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const slugs = [];
  for (const [, attrs, body] of html.matchAll(/<article class="card"([^>]*)>([\s\S]*?)<\/article>/g)) {
    const [, section, slug] = body.match(/class="card-link" href="\.\/(games|tools)\/([^/]+)\/"/);
    if (section !== type) continue;
    assert.equal(attrs.match(/\sid="([^"]+)"/)?.[1], slug, slug);
    slugs.push(slug);
  }
  return slugs;
}

for (const type of ['games', 'tools']) {
  const { works, categories } = CATALOG[type];
  const slugs = cardSlugs(type);

  test(type + ' directories and portal cards each have exactly one valid set of tags', () => {
    const directories = readdirSync(new URL('../' + type, import.meta.url), { withFileTypes: true })
      .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    assert.deepEqual(Object.keys(works).sort(), directories);
    assert.deepEqual(slugs.sort(), directories);
    for (const [slug, keys] of Object.entries(works)) {
      assert.ok(keys.length && new Set(keys).size === keys.length, slug);
      for (const key of keys) assert.ok(Object.hasOwn(categories, key), slug + ' → ' + key);
    }
  });

  test(type + ' categories have unique labels, linkable keys and placeholder examples', () => {
    const labels = new Set();
    for (const [key, [name, example]] of Object.entries(categories)) {
      assert.match(key, /^[a-z][a-z0-9-]*$/);
      assert.ok(name.trim() && example.trim() && !labels.has(name), key);
      labels.add(name);
    }
  });

  test(type + ' counts each work once per tag and assigns zero to unused categories', () => {
    const counts = categoryCounts(type, slugs);
    for (const key of Object.keys(categories)) {
      const tagged = slug => works[slug].includes(key);
      assert.equal(counts.get(key), slugs.filter(tagged).length, key);
    }
  });
}
