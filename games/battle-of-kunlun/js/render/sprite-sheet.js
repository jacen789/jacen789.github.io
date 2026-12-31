// An atlas can be several megapixels. Decoding it synchronously in
// drawImage or transferToImageBitmap stalls input on the first encounter.
let nextId = 0;
export let artRevision = 0;

function readImage(url) {
  return new Promise(resolve => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = async () => {
      // Some engines reject decode() for a drawable image.
      try { await image.decode?.(); } catch {}
      resolve(image.naturalWidth ? image : null);
    };
    image.onerror = () => resolve(null);
    image.src = url.href;
  });
}

// If the guide has already displayed this exact revision, reuse
// the browser's decoded image. A cold atlas is better decoded from
// the compressed bytes: cropping an HTML image can synchronously
// decode the whole sheet inside transferToImageBitmap.
function shareImage(sheet) {
  if (sheet.shared !== 'guide') return sheet.shared;
  const timing = globalThis.window?.performance;
  if (!timing?.getEntriesByName) return true;
  return timing.getEntriesByName(sheet.url.href, 'resource').some(e =>
    e.initiatorType === 'css' || e.initiatorType === 'img');
}

async function readSheet(sheet) {
  if (!shareImage(sheet) && typeof createImageBitmap === 'function' && typeof fetch === 'function') {
    // Let the browser decode the compressed file outside the drawing
    // loop. Atlases also used in HTML or CSS share the browser's image
    // cache via readImage, even when fetch has a separate cache.
    try {
      const response = await fetch(sheet.url, { signal: sheet.abort.signal, cache: sheet.shared ? 'force-cache' : 'default' });
      if (response.ok) {
        const blob = await response.blob();
        if (!sheet.abort.signal.aborted) return await createImageBitmap(blob, sheet.decodeSize);
      }
    } catch {
      // WebP in a Blob is unsupported by some embedded browsers.
    }
  }
  return sheet.abort.signal.aborted ? null : readImage(sheet.url);
}

export class SpriteSheet {
  constructor(url, { shared = false, deferred = false, decodeSize } = {}) {
    this.id = nextId++;
    this.url = url;
    this.shared = shared;
    this.decodeSize = decodeSize;
    this.source = null;
    this.pending = null;
    this.settled = false;
    this.abort = new AbortController();
    if (!deferred) this.prepare();
  }

  get width() { return this.source?.width || 0; }

  prepare() {
    if (!this.pending && !this.abort.signal.aborted && typeof Image !== 'undefined') {
      this.pending = readSheet(this).then(image => {
        this.settled = true;
        if (!image) return;
        // A decode can finish after a rematch or a return to the menu.
        if (this.abort.signal.aborted) image.close?.();
        else {
          this.source = image;
          artRevision++;
        }
      });
    }
    return this.pending;
  }

  release() {
    this.abort.abort();
    this.source?.close?.();
    this.source = null;
  }
}

export function sheetReady(sheet) {
  if (sheet?.source) return true;
  sheet?.prepare();
  return false;
}
