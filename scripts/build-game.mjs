// Build the files served directly by GitHub Pages. No development server is needed.
import { build, version as esbuild } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const slug = 'battle-of-kunlun';
const game = resolve(root, 'games', slug);
const check = process.argv.includes('--check');
const local = path => relative(game, path).split(sep).join('/');
const read = path => readFileSync(join(game, path), 'utf8');
const digest = data => createHash('sha256').update(data).digest('hex');
const hashFile = path => digest(readFileSync(join(game, path)));
const release = read('js/core/config.js').match(/APP_VERSION = '(\d+)'/)[1];
const outputs = new Map();
const inputs = new Set(['../../scripts/build-game.mjs', '../../shared/sw-shell.js']);

// Each asset gets the same URL from CSS, JS, HTML and the offline installer.
const media = {};
for (const dir of ['art', 'audio']) {
  const paths = readdirSync(join(game, dir), { recursive: true }).map(name => name.split(sep).join('/'));
  for (const name of paths.sort()) {
    if (!/\.(webp|wav|mp3|json)$/.test(name)) continue;
    const file = './' + dir + '/' + name;
    const data = readFileSync(join(game, file));
    media[file] = [digest(data), data.length];
  }
}
function pinMedia(source) {
  return source.replace(/((?:\.\.?\/)+)((?:art|audio)\/[\w/-]+\.(?:webp|wav|mp3|json))(?:\?v=[\da-f]+)?/g,
    (_, base, path) => {
      const hash = media['./' + path]?.[0];
      if (!hash) throw new Error('Missing game asset ' + path);
      return base + path + '?v=' + hash.slice(0, 16);
    });
}

// Keep all chunks beside app.js so URLs relative to import.meta.url still
// point at the same images and sounds. Use the same casing for files and imports.
const startup = new Set();
const chunkPattern = /\b(?:activities|battle-runtime|beast-traits|chunk)-[A-Z0-9]{8}\.js\b/g;
const normalizeChunks = text => text.replace(chunkPattern, name => name.toLowerCase());
for (const [entry, output] of [['js/app.js', 'dist/js/app.js'], ['css/app.css', 'dist/app.css']]) {
  const split = entry.endsWith('.js');
  const result = await build({
    absWorkingDir: game, entryPoints: [entry], write: false,
    ...(split ? { outdir: dirname(output), splitting: true, chunkNames: '[name]-[hash]' } : { outfile: output }),
    bundle: true, minify: true, format: 'esm', charset: 'utf8', target: 'es2020',
    legalComments: 'inline', external: ['../art/*'], metafile: true,
    // The portal pins shared modules for native imports. Bundle that same file once.
    plugins: [{
      name: 'shared-modules',
      setup(builder) {
        // Pin before esbuild hashes the chunks so a media update changes its importing chunk.
        builder.onLoad({ filter: /\.js$/ }, ({ path }) => {
          // Give both lazy entries the same already-loaded lobby dependencies.
          // Otherwise esbuild emits tiny app/room and app/battle chunks as
          // separate startup requests. No battle code is pulled into the lobby.
          const common = ['js/activities.js', 'js/battle-runtime.js'].includes(local(path))
            ? ['../../../shared/synth.js', '../../../shared/kunlun-diagram.js', './core/landmarks.js', './ui/lesson-library.js',
              './ui/hero-grid.js', './platform/profile-store.js'].map(name => `import '${name}';`).join('') : '';
          return { contents: common + pinMedia(readFileSync(path, 'utf8')) };
        });
        builder.onResolve({ filter: /\.js\?v=\d+$/ }, ({ path, resolveDir }) =>
          ({ path: resolve(resolveDir, path.split('?')[0]) }));
      },
    }],
  });
  if (split) {
    // Only preload the static import graph. Shared chunks used exclusively
    // by practice and battle must not escape their dynamic boundary.
    const visit = name => {
      for (const dependency of result.metafile.outputs[name].imports) {
        if (dependency.kind !== 'import-statement' || dependency.external) continue;
        const path = normalizeChunks(dependency.path);
        if (startup.has(path)) continue;
        startup.add(path);
        visit(dependency.path);
      }
    };
    visit(output);
  }
  for (const input of Object.keys(result.metafile.inputs)) inputs.add(input);
  for (const file of result.outputFiles) outputs.set(normalizeChunks(local(file.path)), normalizeChunks(pinMedia(file.text)));
}

const scripts = [...outputs.keys()].filter(name => name.startsWith('dist/js/')).sort();
const preload = scripts.filter(name => startup.has(name))
  .map(name => '  <link rel="modulepreload" href="./' + name + '" />\n').join('');
const index = read('index.html').replace(/^  <link rel="modulepreload" href="\.\/dist\/js\/[^"]+" \/>\n/gm, '')
  .replace('  <script defer data-mobile=', preload + '  <script defer data-mobile=')
  .replace(/(name="application-version" content=")\d+"/, '$1' + release + '"')
  .replace(/("(?:\.\/)?(?:icons\/icon\.svg|manifest\.webmanifest|dist\/[\w/.-]+)\?v=)\d+"/g, '$1' + release + '"');
outputs.set('index.html', pinMedia(index));
const portal = read('../../index.html').replace(/(id="battle-of-kunlun" data-release=")\d+"/, '$1' + release + '"');
outputs.set('../../index.html', portal);

// Paths are unversioned inside the code cache. Its name belongs to one release.
const shell = [
  './', './index.html', './classic.html', './manifest.webmanifest', '../../shared/fx.css', '../../shared/mobile.js',
  ...scripts.map(name => './' + name), './dist/app.css', ...readdirSync(join(game, 'icons')).sort().map(name => './icons/' + name),
  ...readdirSync(join(game, 'vendor')).sort().filter(name => /\.(js|html)$/.test(name)).map(name => './vendor/' + name),
];
// The entry files use the release query from index.html. Imported
// chunks already have content-specific names, so keep their URL intact.
const bundles = [...scripts, 'dist/app.css'].map(name => {
  const suffix = (name === 'dist/js/app.js' || name === 'dist/app.css') ? '?v=' + release : '';
  return "  './" + name + suffix + "': '" + digest(outputs.get(name)) + "',";
});
const worker = [
  '// Generated by npm run build:game. Source in scripts/build-game.mjs and shared/sw-shell.js.',
  "importScripts('../../shared/sw-shell.js?v=" + hashFile('../../shared/sw-shell.js').slice(0, 16) + "');",
  '',
  "const CACHE_PREFIX = '" + slug + "-';",
  'const CACHE_NAME = `${CACHE_PREFIX}v' + release + '`;',
  'const APP_SHELL = [',
  ...shell.map(path => "  '" + path + "',"),
  '];',
  'const BUNDLES = {',
  ...bundles,
  '};',
  'const MEDIA = {',
  ...Object.entries(media).map(([path, [hash, bytes]]) => "  '" + path + "': ['" + hash + "', " + bytes + "],"),
  '};',
  '',
  'registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL, MEDIA, BUNDLES);',
  '',
].join('\n');
outputs.set('sw.js', worker);

// Node's source checks also run on a clean clone without installing the bundler.
const hashes = Object.fromEntries([...inputs].sort().map(path => [path, hashFile(path)]));
const artifacts = Object.fromEntries([...outputs].filter(([name]) => !name.startsWith('../'))
  .map(([path, text]) => [path, digest(text)]));
outputs.set('dist/build.json', JSON.stringify({ esbuild, release, inputs: hashes, outputs: artifacts }, null, 2) + '\n');

for (const name of existsSync(join(game, 'dist/js')) ? readdirSync(join(game, 'dist/js')) : []) {
  if (!/^(?:chunk|activities|battle-runtime|beast-traits)-[a-z0-9]{8}\.js$/.test(name) || outputs.has('dist/js/' + name)) continue;
  if (check) throw new Error(name + ' is stale. Run npm run build:game.');
  unlinkSync(join(game, 'dist/js/', name));
}
for (const [name, data] of outputs) {
  const path = join(game, name);
  if (existsSync(path) && data === read(name)) continue;
  if (check) throw new Error(name + ' is stale. Run npm run build:game.');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}
console.log('Kunlun v' + release + ', ' + shell.length + ' shell URLs, ' + Object.keys(media).length + ' media assets.');
