import { execFileSync, spawnSync } from 'node:child_process';

// Node 22 exposes the single-process mode under its experimental name.
// Test flags aren't necessarily allowed in NODE_OPTIONS, so ask the CLI.
const node = process.execPath;
const flags = execFileSync(node, ['--help'], { encoding: 'utf8' });
const isolation = ['--test-isolation', '--experimental-test-isolation'].find(flag => flags.includes(flag));
// A bounded smoke suite: short modules with no file-wide DOM hooks.
// Long scenarios, independent canvas fixtures and repository audits
// stay in the release gate, with a fresh process for every test file.
const modules = [
  'atlas', 'briefing', 'combat-status', 'cast-history', 'environment-cues', 'field-motion', 'lifesteal',
  'difficulty', 'director', 'dash-aim', 'engine', 'field-notes', 'battle-log', 'growth', 'match-score', 'match-reel',
  'ground-note', 'hunt-return', 'recall', 'wild-reflexes', 'impulse', 'world-reactions', 'valley-air', 'swoop', 'team-play', 'team-signals', 'team-view', 'tower-footing',
  'sky-cycle', 'hillside', 'woodland', 'terrain-profile', 'terrain-tactics', 'physical-world', 'thunder', 'river-current', 'river-tactics', 'river-mouth', 'lane-stones', 'stone-ford', 'footing',
  'cast-sync', 'network', 'network-controls', 'transport', 'ui-platform', 'beast-arts', 'tactical-map',
  'signatures', 'team-sight', 'valley-recordings', 'skip-practice', 'shore-practice', 'combo-practice',
];
const result = spawnSync(node, [
  '--test',
  ...(isolation ? [isolation + '=none'] : []),
  '--test-skip-pattern=^\\[slow\\]',
  ...process.argv.slice(2),
  ...modules.map(name => 'games/battle-of-kunlun/tests/' + name + '.test.js'),
  'tests/play-session.test.js', 'tests/dialog.test.js', 'tests/portal-*.test.js',
  'tests/retire-shells.test.js', 'tests/sw-*.test.js', 'tests/shared-primitives.test.js',
], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
