export class SpatialGrid {
  constructor(cellSize = 160, cols = 24, rows = 24) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.cols = cols;
    this.rows = rows;
    this.cells = Array.from({ length: cols * rows }, () => []);
    this._dirty = [];
    this._overflow = new Map();
  }

  _key(cx, cy) {
    return ((cx + 512) << 12) | ((cy + 512) & 0xfff);
  }

  clear() {
    const dirty = this._dirty;
    const cells = this.cells;
    for (let i = 0; i < dirty.length; i++) {
      cells[dirty[i]].length = 0;
    }
    dirty.length = 0;
    if (this._overflow.size > 0) {
      for (const arr of this._overflow.values()) {
        arr.length = 0;
      }
      this._overflow.clear();
    }
  }

  insert(x, y, item) {
    const cx = Math.floor(x * this.invCellSize);
    const cy = Math.floor(y * this.invCellSize);
    if (cx >= 0 && cx < this.cols && cy >= 0 && cy < this.rows) {
      const idx = cy * this.cols + cx;
      const bucket = this.cells[idx];
      if (bucket.length === 0) this._dirty.push(idx);
      bucket.push(item);
      return;
    }
    const k = this._key(cx, cy);
    let bucket = this._overflow.get(k);
    if (!bucket) {
      bucket = [];
      this._overflow.set(k, bucket);
    }
    bucket.push(item);
  }

  query(x, y, radius, out = []) {
    out.length = 0;
    const inv = this.invCellSize;
    const minCx = Math.floor((x - radius) * inv);
    const maxCx = Math.floor((x + radius) * inv);
    const minCy = Math.floor((y - radius) * inv);
    const maxCy = Math.floor((y + radius) * inv);

    const cols = this.cols;
    const rows = this.rows;
    const cells = this.cells;
    const cMin = minCx < 0 ? 0 : minCx;
    const cMax = maxCx >= cols ? cols - 1 : maxCx;
    const rMin = minCy < 0 ? 0 : minCy;
    const rMax = maxCy >= rows ? rows - 1 : maxCy;

    for (let cy = rMin; cy <= rMax; cy++) {
      const rowOff = cy * cols;
      for (let cx = cMin; cx <= cMax; cx++) {
        const bucket = cells[rowOff + cx];
        const bLen = bucket.length;
        for (let i = 0; i < bLen; i++) {
          out.push(bucket[i]);
        }
      }
    }

    if (this._overflow.size > 0 && (minCx < 0 || maxCx >= cols || minCy < 0 || maxCy >= rows)) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          if (cx >= 0 && cx < cols && cy >= 0 && cy < rows) continue;
          const bucket = this._overflow.get(this._key(cx, cy));
          if (bucket) {
            for (let i = 0; i < bucket.length; i++) {
              out.push(bucket[i]);
            }
          }
        }
      }
    }
    return out;
  }
}
