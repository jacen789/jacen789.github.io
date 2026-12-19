// PASS VAULT · Pure Client-Side Cryptographic & Privacy Engine
// Zero dependencies, DOM-free, 100% Node-importable ES Module.

const UINT32_RANGE = 0x100000000;

export const CHARSETS = Object.freeze({
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{}|;:,.<>?',
});

export const AMBIGUOUS_CHARS = '0O1lI';
const AMBIGUOUS_REGEX = /[0O1lI]/g;

export const ENVELOPE_PREFIX = 'PV1:';
export const ENVELOPE_VERSION = 0x01;
export const PBKDF2_ITERATIONS = 150000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;

// Public RFC 6238 / Authenticator documentation test vector (NOT a real credential)
export const RFC_DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
export const RFC_DEMO_TOTP_URI =
  'otpauth://totp/PassVault:rfc-demo@example.com?secret=JBSWY3DPEHPK3PXP&issuer=PassVault&digits=6&period=30';

// 512 curated, clean, everyday memorable English words (exact 9.0 bits per word)
export const PASSPHRASE_WORDS = Object.freeze([
  // Solar, Sky & Cosmos (64)
  'solar', 'lunar', 'orbit', 'comet', 'prism', 'pulse', 'zenith', 'aurora',
  'quasar', 'nebula', 'meteor', 'nova', 'photon', 'star', 'cosmos', 'eclipse',
  'horizon', 'dawn', 'dusk', 'twilight', 'cloud', 'cirrus', 'nimbus', 'breeze',
  'zephyr', 'gale', 'storm', 'thunder', 'spark', 'flash', 'glow', 'beam',
  'radiant', 'halo', 'corona', 'solstice', 'equinox', 'planet', 'apollo', 'atlas',
  'vega', 'orion', 'lyra', 'cygnus', 'sirius', 'polaris', 'meridian', 'azimuth',
  'vector', 'signal', 'beacon', 'flare', 'ember', 'flame', 'blaze', 'sparkle',
  'shimmer', 'glint', 'luster', 'bright', 'clear', 'vivid', 'crisp', 'breezy',

  // Ocean, Harbor & Navigation (64)
  'harbor', 'compass', 'tide', 'anchor', 'voyage', 'marina', 'breaker', 'channel',
  'current', 'drift', 'estuary', 'fjord', 'glacier', 'gulf', 'island', 'islet',
  'jetty', 'kayak', 'keel', 'lagoon', 'lantern', 'helm', 'mast', 'nautical',
  'ocean', 'paddle', 'pier', 'pilot', 'port', 'quay', 'raft', 'reef',
  'rudder', 'sail', 'sailor', 'sandbar', 'schooner', 'sea', 'seagull', 'shell',
  'ship', 'shoal', 'shore', 'skiff', 'skipper', 'sound', 'spray', 'squall',
  'starboard', 'stern', 'strait', 'surf', 'swell', 'vessel', 'wake', 'wave',
  'wharf', 'yacht', 'buoy', 'capstan', 'cargo', 'chart', 'coast', 'coral',

  // Mountains, Earth & Minerals (64)
  'summit', 'canyon', 'ridge', 'valley', 'plateau', 'mesa', 'cliff', 'crag',
  'peak', 'alpine', 'basalt', 'boulder', 'cavern', 'chalk', 'cobalt', 'copper',
  'crystal', 'diamond', 'dune', 'emerald', 'flint', 'fossil', 'garnet', 'geode',
  'granite', 'gravel', 'gypsum', 'iron', 'ivory', 'jade', 'jasper', 'marble',
  'mica', 'mineral', 'nickel', 'obsidian', 'ochre', 'onyx', 'opal', 'pebble',
  'platinum', 'quartz', 'ruby', 'sand', 'sapphire', 'shale', 'silica', 'silver',
  'slate', 'stone', 'sulfur', 'talus', 'terrace', 'titanium', 'topaz', 'tundra',
  'amber', 'agate', 'bronze', 'brass', 'alloy', 'carbon', 'chrome', 'steel',

  // Forest, Flora & Botanicals (64)
  'cedar', 'maple', 'willow', 'birch', 'aspen', 'alder', 'cypress', 'redwood',
  'sequoia', 'spruce', 'pine', 'oak', 'elm', 'beech', 'hazel', 'holly',
  'juniper', 'laurel', 'linden', 'bamboo', 'banyan', 'acacia', 'olive', 'palm',
  'fern', 'moss', 'clover', 'ivy', 'sage', 'thyme', 'basil', 'mint',
  'fennel', 'ginger', 'saffron', 'vanilla', 'cocoa', 'coffee', 'citrus', 'lemon',
  'orange', 'peach', 'plum', 'cherry', 'berry', 'apple', 'apricot', 'mango',
  'melon', 'fig', 'grape', 'walnut', 'almond', 'acorn', 'petal', 'blossom',
  'bloom', 'meadow', 'grove', 'orchard', 'canopy', 'forest', 'timber', 'leaf',

  // Wildlife & Birds (64)
  'falcon', 'eagle', 'hawk', 'osprey', 'heron', 'egret', 'crane', 'stork',
  'swan', 'robin', 'finch', 'sparrow', 'swallow', 'swift', 'lark', 'thrush',
  'wren', 'owl', 'puffin', 'pelican', 'petrel', 'albatross', 'condor', 'raven',
  'magpie', 'kingfisher', 'cardinal', 'oriole', 'starling', 'plover', 'otter', 'beaver',
  'badger', 'fox', 'lynx', 'bobcat', 'cougar', 'panther', 'jaguar', 'tiger',
  'lion', 'wolf', 'coyote', 'bison', 'elk', 'moose', 'caribou', 'gazelle',
  'impala', 'ibex', 'chamois', 'dolphin', 'orca', 'whale', 'narwhal', 'seal',
  'walrus', 'turtle', 'salmon', 'trout', 'marlin', 'firefly', 'monarch', 'cricket',

  // Architecture, Workshop & Craft (64)
  'anvil', 'arch', 'atrium', 'awning', 'balcony', 'barrel', 'belfry', 'bench',
  'bevel', 'bolt', 'bridge', 'buckle', 'cabin', 'cable', 'caliper', 'canvas',
  'castle', 'chapel', 'chisel', 'citadel', 'clamp', 'clasp', 'clock', 'column',
  'corridor', 'courtyard', 'cradle', 'craft', 'trellis', 'cupola', 'dial', 'dome',
  'doorway', 'dowel', 'draft', 'easel', 'enamel', 'engine', 'facade', 'flange',
  'forge', 'foundry', 'frame', 'fresco', 'gable', 'gallery', 'gantry', 'garden',
  'gate', 'gauge', 'gear', 'gimbal', 'girder', 'glass', 'glaze', 'hammer',
  'hangar', 'hearth', 'hinge', 'kiln', 'ladder', 'lathe', 'lattice', 'lever',

  // Music, Instruments & Studio (64)
  'acoustic', 'adagio', 'allegro', 'alto', 'anthem', 'aria', 'ballad', 'banjo',
  'baritone', 'bass', 'baton', 'bell', 'bolero', 'bugle', 'cadence', 'canon',
  'cantata', 'carol', 'cello', 'chime', 'choir', 'chord', 'chorus', 'cinema',
  'clarinet', 'clef', 'coda', 'concert', 'cornet', 'cymbal', 'drum', 'duet',
  'echo', 'encore', 'etude', 'fiddle', 'flute', 'forte', 'fugue', 'gong',
  'guitar', 'harmony', 'harp', 'horn', 'hymn', 'jazz', 'largo', 'lute',
  'lyric', 'mandolin', 'marimba', 'melody', 'meter', 'minuet', 'motif', 'octave',
  'opera', 'organ', 'piano', 'piccolo', 'prelude', 'quartet', 'rhythm', 'sonata',

  // Precision, Travel & Everyday Clarity (64)
  'cipher', 'codex', 'token', 'vault', 'shield', 'aegis', 'armor', 'bastion',
  'banner', 'badge', 'crest', 'crown', 'emblem', 'glyph', 'index', 'journal',
  'ledger', 'letter', 'manual', 'matrix', 'memo', 'mosaic', 'module', 'nexus',
  'node', 'packet', 'panel', 'parcel', 'patent', 'pendant', 'pillar', 'pioneer',
  'pivot', 'plaza', 'pocket', 'portal', 'poster', 'powder', 'puzzle', 'quiver',
  'radar', 'radius', 'rally', 'ranger', 'rapid', 'ratio', 'realm', 'relay',
  'relic', 'remedy', 'ribbon', 'riddle', 'ritual', 'river', 'rocket', 'rover',
  'saddle', 'safari', 'satchel', 'scanner', 'scepter', 'script', 'scroll', 'velvet',
]);

// Deduplicate safety verification at module load (ensures exact unique vocabulary)
const UNIQUE_WORD_POOL = Object.freeze([...new Set(PASSPHRASE_WORDS)]);

// ==================== 1. Unbiased CSPRNG Core ====================

function getCryptoObj() {
  if (typeof globalThis.crypto === 'undefined' || typeof globalThis.crypto.getRandomValues !== 'function') {
    throw new Error('当前运行环境缺少 Web Crypto CSPRNG 支持');
  }
  return globalThis.crypto;
}

/**
 * Unbiased cryptographically secure random integer in [0, max - 1]
 * using rejection sampling over uint32 (zero modulo bias).
 */
export function randomInt(max) {
  if (!Number.isInteger(max) || max < 1 || max > UINT32_RANGE) {
    throw new RangeError('randomInt max must be an integer between 1 and 2^32');
  }
  if (max === 1) return 0;

  const cryptoObj = getCryptoObj();
  const limit = Math.floor(UINT32_RANGE / max) * max;
  const buf = new Uint32Array(1);
  while (true) {
    cryptoObj.getRandomValues(buf);
    if (buf[0] < limit) {
      return buf[0] % max;
    }
  }
}

/**
 * In-place unbiased Fisher-Yates shuffle using CSPRNG randomInt().
 */
export function secureShuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// ==================== 2. CSPRNG Password & Passphrase Studio ====================

export function generatePassword(options = {}) {
  const length = clampInt(options.length, 8, 64, 16);
  const uppercase = options.uppercase !== false;
  const lowercase = options.lowercase !== false;
  const digits = options.digits !== false;
  const symbols = options.symbols !== false;
  const excludeAmbiguous = Boolean(options.excludeAmbiguous);

  const filterPool = (str) => (excludeAmbiguous ? str.replace(AMBIGUOUS_REGEX, '') : str);

  const activePools = [];
  if (uppercase) activePools.push(filterPool(CHARSETS.uppercase));
  if (lowercase) activePools.push(filterPool(CHARSETS.lowercase));
  if (digits) activePools.push(filterPool(CHARSETS.digits));
  if (symbols) activePools.push(filterPool(CHARSETS.symbols));

  const nonEmptyPools = activePools.filter((p) => p.length > 0);
  if (nonEmptyPools.length === 0) {
    throw new Error('至少需要启用一种字符类型');
  }

  const combined = [...new Set(nonEmptyPools.join('').split(''))].join('');
  const chars = [];

  // Guarantee at least one character from each enabled character class
  for (const pool of nonEmptyPools) {
    if (chars.length < length) {
      chars.push(pool[randomInt(pool.length)]);
    }
  }

  while (chars.length < length) {
    chars.push(combined[randomInt(combined.length)]);
  }

  return secureShuffle(chars).join('');
}

export function generatePasswordBatch(count = 5, options = {}) {
  const n = clampInt(count, 1, 20, 5);
  const results = [];
  for (let i = 0; i < n; i++) {
    results.push(generatePassword(options));
  }
  return results;
}

export function generatePassphrase(options = {}) {
  const wordCount = clampInt(options.wordCount, 4, 8, 5);
  const allowedSeparators = ['-', '_', '.', ' ', ''];
  const separator = allowedSeparators.includes(options.separator) ? options.separator : '-';
  const capitalize = options.capitalize !== false;
  const includeNumber = options.includeNumber !== false;

  const words = [];
  for (let i = 0; i < wordCount; i++) {
    const raw = UNIQUE_WORD_POOL[randomInt(UNIQUE_WORD_POOL.length)];
    words.push(capitalize ? raw[0].toUpperCase() + raw.slice(1) : raw);
  }

  if (includeNumber) {
    const numToken = String(10 + randomInt(90)); // 10..99
    // Insert between first and last word for natural readability (e.g. Solar-Harbor-74-Compass-Tide)
    const insertAt = 1 + randomInt(Math.max(1, words.length - 1));
    words.splice(insertAt, 0, numToken);
  }

  return words.join(separator);
}

export function generatePassphraseBatch(count = 5, options = {}) {
  const n = clampInt(count, 1, 20, 5);
  const results = [];
  for (let i = 0; i < n; i++) {
    results.push(generatePassphrase(options));
  }
  return results;
}

// ==================== 3. Live Entropy & Strength Audit ====================

const COMMON_WEAK_PASSWORDS = new Set([
  '123456', '12345678', '123456789', '1234567890', '000000', '111111', '666666', '888888',
  '88888888', 'password', 'password123', 'qwerty', 'qwerty123', 'abc123', 'admin', 'admin123',
  'root', 'letmein', 'welcome', 'iloveyou', 'monkey', 'dragon', 'football', 'baseball',
  'passw0rd', 'p@ssw0rd', 'asdfgh', 'zxcvbn', '1q2w3e4r', '1qaz2wsx', 'test1234', 'guest',
]);

const SEQUENTIAL_TRACKS = [
  '0123456789',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
];

function countSequentialPenalties(lower) {
  let runs = 0;
  for (let i = 0; i <= lower.length - 4; i++) {
    const slice = lower.slice(i, i + 4);
    const rev = slice.split('').reverse().join('');
    for (const track of SEQUENTIAL_TRACKS) {
      if (track.includes(slice) || track.includes(rev)) {
        runs += 1;
        i += 2;
        break;
      }
    }
  }
  return runs;
}

export function formatCrackTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds < 1) return '瞬间破解（< 1 秒）';
  if (seconds < 60) return `约 ${Math.max(1, Math.round(seconds))} 秒`;
  const minutes = seconds / 60;
  if (minutes < 60) return `约 ${Math.round(minutes)} 分钟`;
  const hours = minutes / 60;
  if (hours < 24) return `约 ${Math.round(hours)} 小时`;
  const days = hours / 24;
  if (days < 365) return `约 ${Math.round(days)} 天`;
  const years = days / 365.25;
  if (years < 1e4) return `约 ${Math.round(years).toLocaleString('en-US')} 年`;
  if (years < 1e8) return `约 ${Math.round(years / 1e4).toLocaleString('en-US')} 万年`;
  if (years < 1.38e10) return `约 ${(years / 1e8).toFixed(1)} 亿年`;
  return '超过宇宙年龄（> 138 亿年）';
}

export function auditPasswordStrength(password, context = {}) {
  const str = typeof password === 'string' ? password : '';
  const length = str.length;

  if (length === 0) {
    return {
      length: 0,
      uniqueChars: 0,
      poolSize: 0,
      entropyBits: 0,
      score: 0,
      tier: 'empty',
      tierLabel: '待检测',
      tierSymbol: '○',
      crackTimeSeconds: 0,
      crackTimeLabel: '—',
      classes: { uppercase: false, lowercase: false, digits: false, symbols: false, unicode: false },
      warnings: ['输入或生成任意密码以实时审计熵值与抗破解强度'],
    };
  }

  const hasLower = /[a-z]/.test(str);
  const hasUpper = /[A-Z]/.test(str);
  const hasDigit = /[0-9]/.test(str);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(str) || /\s/.test(str);
  const hasUnicode = /[^\x20-\x7E]/.test(str);

  let poolSize = 0;
  if (hasLower) poolSize += 26;
  if (hasUpper) poolSize += 26;
  if (hasDigit) poolSize += 10;
  if (hasSymbol) poolSize += 32;
  if (hasUnicode) poolSize += 64;
  if (poolSize === 0) poolSize = 26;

  const uniqueChars = new Set(str.split('')).size;
  const warnings = [];
  const lower = str.toLowerCase();

  let entropyBits = length * Math.log2(poolSize);

  // Penalize very low character diversity (e.g. "aaaaaaaaaaaa")
  const uniqueRatio = uniqueChars / length;
  if (uniqueChars <= 2 && length >= 4) {
    entropyBits = Math.min(entropyBits, Math.log2(poolSize) + length * 0.6);
    warnings.push('字符高度重复，极易被暴力字典命中');
  } else if (uniqueRatio < 0.45 && length >= 8) {
    entropyBits *= 0.45 + uniqueRatio;
    warnings.push('重复字符占比偏高，有效熵值已折减');
  }

  // Detect repeated substring pattern (e.g. "abcabcabc")
  const repeatMatch = /^(.{1,8})\1+$/.exec(str);
  if (repeatMatch) {
    entropyBits = Math.min(entropyBits, repeatMatch[1].length * Math.log2(poolSize) + 2);
    warnings.push('检测到周期性重复片段');
  }

  // Detect sequential keyboard/alphabet/digit runs
  const seqRuns = countSequentialPenalties(lower);
  if (seqRuns > 0) {
    entropyBits = Math.max(6, entropyBits - seqRuns * 12);
    warnings.push('包含连续键盘或递增序列（如 1234 / abcd / qwerty）');
  }

  // Check notorious weak passwords
  const compact = lower.replace(/[\s_-]+/g, '');
  if (COMMON_WEAK_PASSWORDS.has(compact)) {
    entropyBits = Math.min(entropyBits, 10);
    warnings.push('命中常见泄露弱口令黑名单，请立即更换');
  }

  // Passphrase-aware exact combinatorial entropy when context explicitly provides wordlist parameters
  if (context && context.mode === 'passphrase' && Number.isFinite(context.wordCount)) {
    const vocabSize = Number(context.wordlistSize) || UNIQUE_WORD_POOL.length;
    const wc = clampInt(context.wordCount, 4, 8, 5);
    let phraseBits = wc * Math.log2(vocabSize);
    if (context.includeNumber) {
      phraseBits += Math.log2(90 * Math.max(1, wc - 1));
    }
    entropyBits = Math.min(entropyBits, phraseBits);
  }

  if (length < 10) {
    warnings.push('长度不足 10 位，建议至少提升至 12–16 位');
  }

  const classCount = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  if (classCount < 3 && length < 16) {
    warnings.push('建议组合大写、小写、数字与符号以扩大搜索空间');
  }

  entropyBits = Math.max(0, Math.round(entropyBits * 10) / 10);

  let tier;
  let tierLabel;
  let tierSymbol;
  let score;
  if (entropyBits < 28) {
    tier = 'very-weak';
    tierLabel = '极弱';
    tierSymbol = '!';
    score = 1;
  } else if (entropyBits < 45) {
    tier = 'weak';
    tierLabel = '偏弱';
    tierSymbol = '△';
    score = 2;
  } else if (entropyBits < 65) {
    tier = 'medium';
    tierLabel = '中等';
    tierSymbol = '◆';
    score = 3;
  } else if (entropyBits < 95) {
    tier = 'strong';
    tierLabel = '强';
    tierSymbol = '✓';
    score = 4;
  } else {
    tier = 'military';
    tierLabel = '军工级';
    tierSymbol = '★';
    score = 5;
  }

  if (warnings.length === 0) {
    warnings.push(
      score >= 5
        ? '熵值达军工级标准，离线 GPU 集群亦难以暴力穷举'
        : '字符分布均衡，未检出明显弱口令或序列模式'
    );
  }

  // Expected average offline crack time at 10^10 guesses/sec (10 billion/s GPU rig)
  const crackTimeSeconds = Math.pow(2, Math.max(0, entropyBits - 1)) / 1e10;

  return {
    length,
    uniqueChars,
    poolSize,
    entropyBits,
    score,
    tier,
    tierLabel,
    tierSymbol,
    crackTimeSeconds,
    crackTimeLabel: formatCrackTime(crackTimeSeconds),
    classes: {
      uppercase: hasUpper,
      lowercase: hasLower,
      digits: hasDigit,
      symbols: hasSymbol,
      unicode: hasUnicode,
    },
    warnings,
  };
}

// ==================== 4. 1-Click Privacy Redactor ====================

export const SAMPLE_PRIVACY_TEXT = [
  '【内部报销与联络单 · 本地脱敏演示】',
  '申请人：张伟（主手机 13800135678，备用 +86 186-9921-4032）',
  '身份证号：110101199205181234',
  '结算银行卡：6222 0210 0112 8899（企业副卡 6228480018881234899）',
  '工作邮箱：zhangwei@example.com / 财务抄送：finance.ops@company.org',
  '报销提交终端：内网 192.168.10.42，代理节点 10.24.88.19',
].join('\n');

const REDACT_DETECTORS = [
  {
    category: 'email',
    priority: 5,
    regex: /(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?![A-Za-z0-9._%+-])/g,
    format(match, mode) {
      if (mode === 'full') return '****@****';
      const local = match[1];
      const domain = match[2];
      return `${local[0]}***@${domain}`;
    },
  },
  {
    category: 'idCard',
    priority: 4,
    regex: /(?<![0-9A-Za-z])([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?![0-9A-Za-z])/g,
    format(match, mode) {
      if (mode === 'full') return '******************';
      const raw = match[1];
      return `${raw.slice(0, 6)}********${raw.slice(-4)}`;
    },
  },
  {
    category: 'bankCard',
    priority: 3,
    regex: /(?<!\d)([3-6]\d{3}(?:[ -]?\d{4}){3}(?:[ -]?\d{1,3})?)(?!\d)/g,
    validate(match) {
      const digits = match[1].replace(/\D/g, '');
      return digits.length >= 16 && digits.length <= 19;
    },
    format(match, mode) {
      if (mode === 'full') return '**** **** **** ****';
      const digits = match[1].replace(/\D/g, '');
      return `${digits.slice(0, 4)} **** **** ${digits.slice(-4)}`;
    },
  },
  {
    category: 'phone',
    priority: 2,
    regex: /(?<!\d)(\+?86[ -]?)?(1[3-9]\d)[ -]?(\d{4})[ -]?(\d{4})(?!\d)/g,
    format(match, mode) {
      if (mode === 'full') return '***********';
      const prefix = match[1] || '';
      return `${prefix}${match[2]}****${match[4]}`;
    },
  },
  {
    category: 'ipv4',
    priority: 1,
    regex: /(?<![\d.])((?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\d.])/g,
    format(match, mode) {
      if (mode === 'full') return '***.***.***.***';
      const parts = match[0].split('.');
      return `${parts[0]}.${parts[1]}.***.***`;
    },
  },
];

export function redactSensitiveText(text, options = {}) {
  const input = typeof text === 'string' ? text : '';
  const mode = options.mode === 'full' ? 'full' : 'keep-ends';
  const enabled = {
    phone: options.phone !== false,
    idCard: options.idCard !== false,
    bankCard: options.bankCard !== false,
    email: options.email !== false,
    ipv4: options.ipv4 !== false,
  };

  const counts = {
    phone: 0,
    idCard: 0,
    bankCard: 0,
    email: 0,
    ipv4: 0,
    custom: 0,
    total: 0,
  };

  if (!input) {
    return { redactedText: '', counts, matches: [] };
  }

  const candidates = [];
  for (const detector of REDACT_DETECTORS) {
    if (!enabled[detector.category]) continue;
    detector.regex.lastIndex = 0;
    let m;
    while ((m = detector.regex.exec(input)) !== null) {
      if (detector.validate && !detector.validate(m)) continue;
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        category: detector.category,
        priority: detector.priority,
        replacement: detector.format(m, mode),
      });
    }
  }

  // Resolve overlapping spans: highest priority first, then longer span, then earlier index
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const lenDiff = (b.end - b.start) - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted = [];
  for (const cand of candidates) {
    const overlaps = accepted.some((acc) => cand.start < acc.end && cand.end > acc.start);
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  // Match literal terms against the original, including overlapping occurrences.
  const terms = new Set(String(options.terms ?? '').split(/\r?\n/).map(term => term.trim()).filter(Boolean));
  for (const term of terms) {
    for (let start = input.indexOf(term); start !== -1; start = input.indexOf(term, start + 1)) {
      accepted.push({ start, end: start + term.length, category: 'custom', replacement: '***' });
    }
  }
  accepted.sort((a, b) => a.start - b.start);

  // Mask the whole union when a custom term overlaps a detector, including kept ends.
  const spans = [];
  for (const item of accepted) {
    const last = spans.at(-1);
    if (last && item.start < last.end) {
      last.end = Math.max(last.end, item.end);
      last.category = 'custom';
      last.replacement = '***';
    } else {
      spans.push(item);
    }
  }

  let cursor = 0;
  const parts = [];
  for (const item of spans) {
    parts.push(input.slice(cursor, item.start));
    parts.push(item.replacement);
    cursor = item.end;
    counts[item.category] += 1;
    counts.total += 1;
  }
  parts.push(input.slice(cursor));

  return {
    redactedText: parts.join(''),
    counts,
    matches: spans.map(({ start, end, category, replacement }) => ({
      start,
      end,
      category,
      replacement,
    })),
  };
}

// ==================== 5. AES-256-GCM Local Ciphertext Envelope (PV1) ====================

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function base64UrlEncode(bytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triple >> 18) & 0x3f];
    out += alphabet[(triple >> 12) & 0x3f];
    if (hasB1) out += alphabet[(triple >> 6) & 0x3f];
    if (hasB2) out += alphabet[triple & 0x3f];
  }
  return out;
}

export function base64UrlDecode(input) {
  const clean = String(input || '').replace(/\s+/g, '').replace(/=+$/, '');
  if (!clean || !/^[A-Za-z0-9\-_]+$/.test(clean) || clean.length % 4 === 1) {
    throw new Error('密文信封 Base64 编码格式无效');
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const lookup = new Int16Array(128).fill(-1);
  for (let i = 0; i < alphabet.length; i++) {
    lookup[alphabet.charCodeAt(i)] = i;
  }

  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let ptr = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = lookup[clean.charCodeAt(i)];
    const c1 = lookup[clean.charCodeAt(i + 1)];
    const c2 = i + 2 < clean.length ? lookup[clean.charCodeAt(i + 2)] : 0;
    const c3 = i + 3 < clean.length ? lookup[clean.charCodeAt(i + 3)] : 0;
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (ptr < outLen) out[ptr++] = (triple >> 16) & 0xff;
    if (ptr < outLen) out[ptr++] = (triple >> 8) & 0xff;
    if (ptr < outLen) out[ptr++] = triple & 0xff;
  }
  return out;
}

async function deriveAesGcmKey(passphrase, salt, usage) {
  const cryptoObj = getCryptoObj();
  if (!cryptoObj.subtle) {
    throw new Error('当前环境不支持 Web Crypto Subtle（请通过 HTTPS 或 localhost 访问）');
  }
  const encoder = new TextEncoder();
  const baseKey = await cryptoObj.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

/**
 * Encrypts plaintext into a self-contained PV1:... AES-256-GCM envelope.
 * Binary format: [version:1B][salt:16B][iv:12B][ciphertext+16B-GCM-tag]
 * Header bytes [version, salt, iv] are bound as AES-GCM Additional Authenticated Data (AAD).
 */
export async function encryptEnvelope(plaintext, passphrase) {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new Error('请输入需要加密的明文内容');
  }
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('请输入加密口令');
  }

  const cryptoObj = getCryptoObj();
  const salt = new Uint8Array(SALT_BYTES);
  const iv = new Uint8Array(IV_BYTES);
  cryptoObj.getRandomValues(salt);
  cryptoObj.getRandomValues(iv);

  const header = new Uint8Array(1 + SALT_BYTES + IV_BYTES);
  header[0] = ENVELOPE_VERSION;
  header.set(salt, 1);
  header.set(iv, 1 + SALT_BYTES);

  const key = await deriveAesGcmKey(passphrase, salt, 'encrypt');
  const plainBytes = new TextEncoder().encode(plaintext);

  const cipherBuffer = await cryptoObj.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: header, tagLength: 128 },
    key,
    plainBytes
  );
  const cipherBytes = new Uint8Array(cipherBuffer);

  const combined = new Uint8Array(header.length + cipherBytes.length);
  combined.set(header, 0);
  combined.set(cipherBytes, header.length);

  return {
    envelope: `${ENVELOPE_PREFIX}${base64UrlEncode(combined)}`,
    version: ENVELOPE_VERSION,
    iterations: PBKDF2_ITERATIONS,
    saltHex: bytesToHex(salt),
    ivHex: bytesToHex(iv),
    plaintextBytes: plainBytes.length,
    ciphertextBytes: cipherBytes.length,
  };
}

/**
 * Decrypts and authenticates a PV1:... AES-256-GCM envelope.
 * Immediately rejects wrong passphrases or any single-bit tampering.
 */
export async function decryptEnvelope(envelopeText, passphrase) {
  if (typeof envelopeText !== 'string' || envelopeText.trim().length === 0) {
    throw new Error('请粘贴 PV1:... 密文信封');
  }
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('请输入解密口令');
  }

  const cleaned = envelopeText.replace(/\s+/g, '');
  if (!cleaned.startsWith(ENVELOPE_PREFIX)) {
    throw new Error('信封格式无效：必须以 PV1: 开头');
  }

  const payload = base64UrlDecode(cleaned.slice(ENVELOPE_PREFIX.length));
  const headerLen = 1 + SALT_BYTES + IV_BYTES;
  // Minimum payload = header (29B) + 16B GCM auth tag
  if (payload.length < headerLen + 16) {
    throw new Error('密文信封长度不完整或已损坏');
  }

  const version = payload[0];
  if (version !== ENVELOPE_VERSION) {
    throw new Error(`不支持的信封版本：0x${version.toString(16)}`);
  }

  const header = payload.slice(0, headerLen);
  const salt = payload.slice(1, 1 + SALT_BYTES);
  const iv = payload.slice(1 + SALT_BYTES, headerLen);
  const cipherBytes = payload.slice(headerLen);

  const key = await deriveAesGcmKey(passphrase, salt, 'decrypt');
  const cryptoObj = getCryptoObj();

  try {
    const plainBuffer = await cryptoObj.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: header, tagLength: 128 },
      key,
      cipherBytes
    );
    const plaintext = new TextDecoder('utf-8', { fatal: true }).decode(plainBuffer);
    return {
      plaintext,
      version,
      iterations: PBKDF2_ITERATIONS,
      saltHex: bytesToHex(salt),
      ivHex: bytesToHex(iv),
      verified: true,
    };
  } catch {
    throw new Error('解密失败：口令错误或密文信封已被篡改');
  }
}

// ==================== 6. Pure-JS RFC 4648 Base32 + RFC 4226 / RFC 6238 TOTP ====================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(input) {
  if (typeof input !== 'string') {
    throw new Error('Base32 密钥必须为字符串');
  }
  const normalized = input.toUpperCase().replace(/[\s-]+/g, '').replace(/=+$/, '');
  if (normalized.length === 0) {
    throw new Error('请输入有效的 Base32 密钥');
  }

  let bits = 0;
  let value = 0;
  const output = [];

  for (let i = 0; i < normalized.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(normalized[i]);
    if (idx === -1) {
      throw new Error(`密钥包含非法 Base32 字符 "${normalized[i]}"（仅允许 A-Z 与 2-7）`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((value >>> bits) & 0xff);
    }
  }

  if (output.length === 0) {
    throw new Error('Base32 密钥长度过短，无法解码');
  }
  return new Uint8Array(output);
}

function rotl32(val, shift) {
  return ((val << shift) | (val >>> (32 - shift))) >>> 0;
}

/**
 * Pure-JS FIPS 180-4 SHA-1 implementation (works offline & even in non-secure contexts).
 */
export function sha1(inputBytes) {
  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  const len = bytes.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[len] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f;
      let k;
      if (i < 20) {
        f = (b & c) | ((~b) & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl32(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl32(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const digest = new Uint8Array(20);
  const outView = new DataView(digest.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return digest;
}

/**
 * Pure-JS RFC 2104 HMAC-SHA1.
 */
export function hmacSha1(keyBytes, messageBytes) {
  const blockSize = 64;
  let key = keyBytes instanceof Uint8Array ? keyBytes : new Uint8Array(keyBytes);
  const msg = messageBytes instanceof Uint8Array ? messageBytes : new Uint8Array(messageBytes);

  if (key.length > blockSize) {
    key = sha1(key);
  }

  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(key, 0);

  const ipad = new Uint8Array(blockSize + msg.length);
  const opad = new Uint8Array(blockSize + 20);
  for (let i = 0; i < blockSize; i++) {
    ipad[i] = paddedKey[i] ^ 0x36;
    opad[i] = paddedKey[i] ^ 0x5c;
  }
  ipad.set(msg, blockSize);
  const innerHash = sha1(ipad);
  opad.set(innerHash, blockSize);
  return sha1(opad);
}

/**
 * Parses an otpauth://totp/... URI into structured parameters.
 */
export function parseOtpAuthUri(uriString) {
  const trimmed = String(uriString || '').trim();
  if (!trimmed.toLowerCase().startsWith('otpauth://')) {
    throw new Error('URI 必须以 otpauth:// 开头');
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('无法解析 otpauth URI 格式');
  }

  const type = parsed.hostname.toLowerCase();
  if (type !== 'totp') {
    throw new Error(`当前仅支持 otpauth://totp/（收到 ${type || '未知类型'}）`);
  }

  const rawLabel = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  let issuerFromLabel = '';
  let account = rawLabel;
  if (rawLabel.includes(':')) {
    const splitIdx = rawLabel.indexOf(':');
    issuerFromLabel = rawLabel.slice(0, splitIdx).trim();
    account = rawLabel.slice(splitIdx + 1).trim();
  }

  const params = parsed.searchParams;
  const secret = (params.get('secret') || '').trim();
  if (!secret) {
    throw new Error('otpauth URI 缺少 secret 参数');
  }

  // Validate Base32 immediately
  base32Decode(secret);

  const issuer = (params.get('issuer') || issuerFromLabel || '').trim();
  const algorithm = (params.get('algorithm') || 'SHA1').toUpperCase();
  const digitsRaw = params.get('digits');
  const periodRaw = params.get('period');
  const digits = digitsRaw ? clampInt(digitsRaw, 6, 8, 6) : 6;
  const period = periodRaw ? clampInt(periodRaw, 10, 120, 30) : 30;

  return {
    type: 'totp',
    label: rawLabel,
    issuer,
    account,
    secret: secret.toUpperCase().replace(/[\s-]+/g, ''),
    algorithm,
    digits,
    period,
  };
}

/**
 * RFC 4226 HOTP code generation from secret bytes and 64-bit counter.
 */
export function generateHotp(secretBytes, counter, digits = 6) {
  const safeDigits = clampInt(digits, 6, 8, 6);
  const safeCounter = Math.max(0, Math.floor(Number(counter) || 0));
  const counterBuf = new Uint8Array(8);
  const view = new DataView(counterBuf.buffer);
  const high = Math.floor(safeCounter / 0x100000000);
  const low = safeCounter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const digest = hmacSha1(secretBytes, counterBuf);
  const offset = digest[19] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const mod = 10 ** safeDigits;
  return String(binary % mod).padStart(safeDigits, '0');
}

/**
 * RFC 6238 TOTP generator accepting either a raw Base32 secret OR an otpauth://totp/... URI.
 */
export function generateTotp(secretOrUri, options = {}) {
  const raw = String(secretOrUri || '').trim();
  if (!raw) {
    throw new Error('请输入 Base32 密钥或 otpauth://totp/ 链接');
  }

  let secretStr = raw;
  let issuer = '';
  let account = '';
  let algorithm = 'SHA1';
  let period = clampInt(options.period, 10, 120, 30);
  let digits = clampInt(options.digits, 6, 8, 6);
  let warning = '';

  if (raw.toLowerCase().startsWith('otpauth://')) {
    const parsed = parseOtpAuthUri(raw);
    secretStr = parsed.secret;
    issuer = parsed.issuer;
    account = parsed.account;
    algorithm = parsed.algorithm;
    period = options.period ? clampInt(options.period, 10, 120, parsed.period) : parsed.period;
    digits = options.digits ? clampInt(options.digits, 6, 8, parsed.digits) : parsed.digits;
    if (algorithm !== 'SHA1') {
      warning = `URI 声明算法为 ${algorithm}，当前离线验证器采用标准 HMAC-SHA1 计算`;
    }
  }

  const secretBytes = base32Decode(secretStr);
  const timestampMs = Number.isFinite(options.timestampMs) ? options.timestampMs : Date.now();
  const epochSec = Math.floor(timestampMs / 1000);
  const counter = Math.floor(epochSec / period);

  const exactElapsed = ((timestampMs / 1000) % period + period) % period;
  const exactRemainingSec = period - exactElapsed;
  const remainingSec = Math.max(1, Math.min(period, Math.ceil(exactRemainingSec)));
  const progress = Math.max(0, Math.min(1, exactRemainingSec / period));

  const code = generateHotp(secretBytes, counter, digits);
  const nextCode = generateHotp(secretBytes, counter + 1, digits);

  return {
    code,
    nextCode,
    digits,
    period,
    counter,
    epochSec,
    remainingSec,
    exactRemainingSec,
    progress,
    algorithm: 'SHA1',
    issuer,
    account,
    secretNormalized: secretStr.toUpperCase().replace(/[\s-]+/g, ''),
    warning,
  };
}
