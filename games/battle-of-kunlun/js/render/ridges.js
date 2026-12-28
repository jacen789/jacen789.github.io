// A sample is the projection of the nearest Blender surface along
// a viewing ray. Zero is clear. Other symbols are in two-unit steps.
export const RIDGE_LEVELS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
export const RIDGE_STEP = 4;
export const ridgeRegions = [];
let loading;

// The contour walker needs one empty cell on all four sides.
// Discard an incomplete download before exposing any part of it.
function region(section) {
  const { x, y, width, closed, open, bit } = section;
  const valid = rows => Array.isArray(rows) && rows.length >= 3 &&
    rows.length <= 256 && rows[0] === '' && rows.at(-1) === '' &&
    rows.every(row => typeof row === 'string' && row.length < width && (!row || row[0] === '0'));
  if (![x, y, width, bit].every(Number.isInteger) || width <= 2 || width > 256 ||
      !valid(closed) || (bit && (!valid(open) || open.length !== closed.length))) throw new Error('Invalid ridge');
  return { section, right: x + RIDGE_STEP * width, bottom: y + RIDGE_STEP * closed.length };
}

async function load(request) {
  const response = await request(new URL('../../art/relief.json', import.meta.url));
  if (!response.ok) throw new Error('Missing relief');
  const data = await response.json();
  if (data?.step !== RIDGE_STEP || !data.sections?.length) throw new Error('Invalid relief');
  ridgeRegions.push(...data.sections.map(region));
  return true;
}

export function prepareRidges(request = globalThis.fetch) {
  // The map remains playable while loading. Retry on the next match,
  // never in a hot drawing loop.
  loading ??= load(request).catch(() => {
    loading = null;
    return false;
  });
  return loading;
}
