import { clampPan, renderGradedCanvas, resolveGradeParams } from './photo.js';

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 vUv;

uniform sampler2D uTex;
uniform sampler2D uLut;
uniform vec2 uOutSize;
uniform vec2 uSrcSize;
uniform vec2 uEffSize;
uniform float uTurns;
uniform float uStraighten;
uniform float uTotalScale;
uniform vec2 uPan;
uniform vec2 uFlip;

uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform vec3 uWb;
uniform float uVibrance;
uniform float uSaturation;
uniform float uMonoMix;
uniform vec3 uLuma;
uniform mat3 uMatrix;
uniform vec3 uSplitShadow;
uniform vec3 uSplitHighlight;
uniform float uGrain;
uniform float uVignette;
uniform float uClarity;
uniform float uHalation;

uniform float uSplitX;       // < 0 disables split compare; otherwise 0..1 shows original left of uSplitX
uniform float uZebra;        // 1.0 enables clipping zebra overlay
uniform float uPeaking;      // 1.0 enables focus peaking edge highlight
uniform float uTime;

float luma709(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float haloEnergy(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  vec3 s = clamp(texture2D(uTex, uv).rgb * uExposure * uWb, 0.0, 1.0);
  float l = luma709(s);
  float t = clamp((l - 0.72) / 0.28, 0.0, 1.0);
  return t * t;
}

vec2 mapUv(vec2 uv) {
  // Centered output coordinates (Y down)
  vec2 p = vec2(uv.x - 0.5, 0.5 - uv.y) * uOutSize;
  p *= uFlip;
  float ca = cos(uStraighten);
  float sa = sin(uStraighten);
  p = vec2(p.x * ca + p.y * sa, -p.x * sa + p.y * ca);
  p = p * uTotalScale + uPan;
  // Undo 90-degree increments (CW turns)
  if (uTurns > 0.5 && uTurns < 1.5) p = vec2(p.y, -p.x);
  else if (uTurns > 1.5 && uTurns < 2.5) p = vec2(-p.x, -p.y);
  else if (uTurns > 2.5) p = vec2(-p.y, p.x);
  return p / uSrcSize + 0.5;
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z) - 0.5;
}

vec3 sampleCurve(vec3 c) {
  return vec3(
    texture2D(uLut, vec2(clamp(c.r, 0.0, 1.0), 0.5)).r,
    texture2D(uLut, vec2(clamp(c.g, 0.0, 1.0), 0.5)).r,
    texture2D(uLut, vec2(clamp(c.b, 0.0, 1.0), 0.5)).r
  );
}

void main() {
  vec2 suv = mapUv(vUv);
  if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) {
    gl_FragColor = vec4(0.035, 0.043, 0.059, 1.0);
    return;
  }
  vec3 raw = texture2D(uTex, suv).rgb;
  vec3 c = raw;

  bool isOriginalSide = uSplitX >= 0.0 && vUv.x < uSplitX;
  if (!isOriginalSide) {
    if (uClarity > 0.01) {
      vec2 tx = 1.0 / uSrcSize;
      float l0 = luma709(raw);
      float lb = (
        l0 * 4.0 +
        luma709(texture2D(uTex, suv + vec2(tx.x, 0.0)).rgb) +
        luma709(texture2D(uTex, suv - vec2(tx.x, 0.0)).rgb) +
        luma709(texture2D(uTex, suv + vec2(0.0, tx.y)).rgb) +
        luma709(texture2D(uTex, suv - vec2(0.0, tx.y)).rgb)
      ) * 0.125;
      c += (l0 - lb) * uClarity * 0.95;
    }

    c = clamp(c * uExposure * uWb, 0.0, 1.0);
    float lum = luma709(c);
    float sm = (1.0 - lum) * (1.0 - lum);
    float hm = lum * lum;
    float lift = uShadows * 0.34 * sm * (1.0 - lum * 0.4) + uHighlights * 0.34 * hm * (0.4 + lum * 0.6);
    c = clamp(c + lift, 0.0, 1.0);

    c = clamp((c - 0.48) * uContrast + 0.48, 0.0, 1.0);
    c = clamp(uMatrix * c, 0.0, 1.0);

    float gray = luma709(c);
    if (abs(uVibrance) > 0.001) {
      float mx = max(c.r, max(c.g, c.b));
      float mn = min(c.r, min(c.g, c.b));
      float satNow = mx > 0.001 ? (mx - mn) / mx : 0.0;
      c = mix(vec3(gray), c, 1.0 + uVibrance * 0.55 * (1.0 - satNow));
    }
    if (abs(uSaturation - 1.0) > 0.001) {
      c = mix(vec3(gray), c, uSaturation);
    }
    if (uMonoMix > 0.001) {
      float mLum = clamp(dot(c, uLuma), 0.0, 1.0);
      c = mix(c, vec3(mLum), uMonoMix);
    }

    float lum2 = clamp(luma709(c), 0.0, 1.0);
    c = clamp(c + uSplitShadow * (1.0 - lum2) * (1.0 - lum2) + uSplitHighlight * lum2 * lum2, 0.0, 1.0);
    c = sampleCurve(c);

    if (uHalation > 0.005) {
      float minDim = min(uSrcSize.x, uSrcSize.y);
      vec2 r1 = (minDim * 0.0065) / uSrcSize;
      vec2 r2 = (minDim * 0.017) / uSrcSize;
      float inner = haloEnergy(suv) * 0.24;
      inner += (
        haloEnergy(suv + vec2(r1.x, 0.0)) +
        haloEnergy(suv - vec2(r1.x, 0.0)) +
        haloEnergy(suv + vec2(0.0, r1.y)) +
        haloEnergy(suv - vec2(0.0, r1.y))
      ) * 0.11;
      inner += (
        haloEnergy(suv + vec2(r1.x * 0.707, r1.y * 0.707)) +
        haloEnergy(suv + vec2(-r1.x * 0.707, r1.y * 0.707)) +
        haloEnergy(suv + vec2(r1.x * 0.707, -r1.y * 0.707)) +
        haloEnergy(suv + vec2(-r1.x * 0.707, -r1.y * 0.707))
      ) * 0.08;
      float outer = (
        haloEnergy(suv + vec2(r2.x, 0.0)) +
        haloEnergy(suv - vec2(r2.x, 0.0)) +
        haloEnergy(suv + vec2(0.0, r2.y)) +
        haloEnergy(suv - vec2(0.0, r2.y)) +
        haloEnergy(suv + vec2(r2.x * 0.707, r2.y * 0.707)) +
        haloEnergy(suv + vec2(-r2.x * 0.707, r2.y * 0.707)) +
        haloEnergy(suv + vec2(r2.x * 0.707, -r2.y * 0.707)) +
        haloEnergy(suv + vec2(-r2.x * 0.707, -r2.y * 0.707))
      ) * 0.125;
      float bloom = clamp(inner * 0.55 + outer * 0.75, 0.0, 1.0);
      float haloAmt = bloom * uHalation * 0.85;
      c = clamp(c + vec3(
        (1.0 - c.r * 0.45) * haloAmt,
        (1.0 - c.g * 0.55) * haloAmt * 0.28,
        (1.0 - c.b * 0.65) * haloAmt * 0.05
      ), 0.0, 1.0);
    }

    if (uVignette > 0.005) {
      vec2 nd = vUv * 2.0 - 1.0;
      float vig = 1.0 - clamp((dot(nd, nd) - 0.32) * 0.62, 0.0, 1.0) * uVignette * 0.72;
      c *= vig;
    }
    if (uGrain > 0.005) {
      float midW = 0.35 + 0.65 * (1.0 - abs(lum2 * 2.0 - 1.0));
      float n = hash12(gl_FragCoord.xy + fract(uTime) * 17.0) * uGrain * 0.13 * midW;
      c = clamp(c + n, 0.0, 1.0);
    }
  }

  // Optional optical clipping zebra overlay (highlights >= 96%, shadows <= 2%)
  if (uZebra > 0.5) {
    float zl = luma709(c);
    float stripe = step(0.55, fract((gl_FragCoord.x + gl_FragCoord.y + uTime * 28.0) / 10.0));
    if (zl >= 0.96 && stripe > 0.5) {
      c = mix(c, vec3(0.95, 0.36, 0.28), 0.78);
    } else if (zl <= 0.02 && stripe > 0.5) {
      c = mix(c, vec3(0.32, 0.76, 0.98), 0.72);
    }
  }

  // Optional optical Sobel focus peaking highlight
  if (uPeaking > 0.5) {
    vec2 tx = 1.5 / uSrcSize;
    float tl = luma709(texture2D(uTex, suv + vec2(-tx.x, -tx.y)).rgb);
    float t  = luma709(texture2D(uTex, suv + vec2(0.0, -tx.y)).rgb);
    float tr = luma709(texture2D(uTex, suv + vec2(tx.x, -tx.y)).rgb);
    float l  = luma709(texture2D(uTex, suv + vec2(-tx.x, 0.0)).rgb);
    float r  = luma709(texture2D(uTex, suv + vec2(tx.x, 0.0)).rgb);
    float bl = luma709(texture2D(uTex, suv + vec2(-tx.x, tx.y)).rgb);
    float b  = luma709(texture2D(uTex, suv + vec2(0.0, tx.y)).rgb);
    float br = luma709(texture2D(uTex, suv + vec2(tx.x, tx.y)).rgb);
    float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
    float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
    float edge = sqrt(gx * gx + gy * gy);
    if (edge > 0.42) {
      float strength = clamp((edge - 0.42) * 2.4, 0.35, 0.95);
      c = mix(c, vec3(0.96, 0.78, 0.32), strength);
    }
  }

  gl_FragColor = vec4(c, 1.0);
}
`;

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/**
 * Real-time WebGL1 viewfinder preview matching `photo.js` math, with automatic
 * downscaled Canvas 2D fallback when WebGL is unavailable.
 */
export class DarkroomPreview {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.gl = null;
    this.ctx2d = null;
    this.program = null;
    this.u = {};
    this.tex = null;
    this.lutTex = null;
    this.buf = null;
    this.lutBytes = new Uint8Array(256 * 4);
    this.lastSource = null;
    this.lastSourceKey = '';
    this.maxTexSize = 2048;
    this._contextLost = false;
    this._uploadCanvas = null;
    this._createCanvas = options.createCanvas || ((w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    });
    this.onContextRestored = options.onContextRestored || null;
    this._onContextLost = (e) => {
      e?.preventDefault?.();
      this._contextLost = true;
      this.invalidateSource();
    };
    this._onContextRestored = () => {
      this._contextLost = false;
      this.gl = null;
      this.program = null;
      this.tex = null;
      this.lutTex = null;
      this.buf = null;
      this.u = {};
      this.invalidateSource();
      this._init();
      this.onContextRestored?.();
    };
    this.canvas?.addEventListener?.('webglcontextlost', this._onContextLost);
    this.canvas?.addEventListener?.('webglcontextrestored', this._onContextRestored);
    this._init();
  }

  _init() {
    if (!this.canvas || typeof this.canvas.getContext !== 'function') return;
    let gl = null;
    try {
      gl = this.canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
    } catch {
      gl = null;
    }
    if (!gl) {
      this.ctx2d = this.canvas.getContext('2d', { willReadFrequently: true });
      return;
    }
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      this.ctx2d = this.canvas.getContext('2d', { willReadFrequently: true });
      return;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      this.ctx2d = this.canvas.getContext('2d', { willReadFrequently: true });
      return;
    }
    this.gl = gl;
    this.program = prog;
    this.maxTexSize = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048);

    const buf = gl.createBuffer();
    this.buf = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const makeTex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    };
    this.tex = makeTex();
    this.lutTex = makeTex();

    const names = [
      'uTex', 'uLut', 'uOutSize', 'uSrcSize', 'uEffSize', 'uTurns', 'uStraighten',
      'uTotalScale', 'uPan', 'uFlip', 'uExposure', 'uContrast', 'uHighlights',
      'uShadows', 'uWb', 'uVibrance', 'uSaturation', 'uMonoMix', 'uLuma', 'uMatrix',
      'uSplitShadow', 'uSplitHighlight', 'uGrain', 'uVignette', 'uClarity', 'uHalation',
      'uSplitX', 'uZebra', 'uPeaking', 'uTime',
    ];
    for (const n of names) this.u[n] = gl.getUniformLocation(prog, n);
  }

  get isGpu() {
    return Boolean(this.gl);
  }

  invalidateSource() {
    this.lastSource = null;
    this.lastSourceKey = '';
  }

  _prepareTextureSource(source, rawW, rawH) {
    const limit = Math.max(64, this.maxTexSize || 2048);
    if (Math.max(rawW, rawH) <= limit) return source;
    const scale = limit / Math.max(rawW, rawH);
    const dw = Math.max(1, Math.round(rawW * scale));
    const dh = Math.max(1, Math.round(rawH * scale));
    if (!this._uploadCanvas) {
      this._uploadCanvas = this._createCanvas(dw, dh);
    } else if (this._uploadCanvas.width !== dw || this._uploadCanvas.height !== dh) {
      this._uploadCanvas.width = dw;
      this._uploadCanvas.height = dh;
    }
    const ctx = this._uploadCanvas.getContext?.('2d');
    if (!ctx) return source;
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, dw, dh);
    ctx.drawImage(source, 0, 0, dw, dh);
    return this._uploadCanvas;
  }

  render(source, state) {
    const {
      crop, mirrored, flipY, rotate90, straightenDeg, zoom, panX, panY,
      lookId, grade, splitX = -1, zebra = false, peaking = false, time = 0, isVideo = false,
      displayW = 640, displayH = 480,
    } = state;
    if (!source || !crop.sw || !crop.sh || !displayW || !displayH) return;

    const rawW = source.naturalWidth || source.videoWidth || 0;
    const rawH = source.naturalHeight || source.videoHeight || 0;
    if (!rawW || !rawH) return;

    const dpr = Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, this.gl ? 2 : 1.25);
    const maxPreview = this.gl ? 1600 : 720;
    let cw = Math.max(2, Math.round(displayW * dpr));
    let ch = Math.max(2, Math.round(displayH * dpr));
    if (Math.max(cw, ch) > maxPreview) {
      const k = maxPreview / Math.max(cw, ch);
      cw = Math.max(2, Math.round(cw * k));
      ch = Math.max(2, Math.round(ch * k));
    }
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }

    if (!this.gl) {
      this._render2d(source, state, cw, ch);
      return;
    }

    const gl = this.gl;
    if (this._contextLost || gl.isContextLost?.()) return;

    const key = isVideo ? '' : `${source.src || 'img'}:${rawW}x${rawH}`;
    if (isVideo || this.lastSource !== source || this.lastSourceKey !== key) {
      const texSource = this._prepareTextureSource(source, rawW, rawH);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texSource);
      } catch {
        return;
      }
      this.lastSource = source;
      this.lastSourceKey = key;
    }

    const p = resolveGradeParams(lookId, grade);
    for (let i = 0; i < 256; i++) {
      const v = Math.max(0, Math.min(255, Math.round(p.curveLut[i] * 255)));
      const o = i << 2;
      this.lutBytes[o] = v;
      this.lutBytes[o + 1] = v;
      this.lutBytes[o + 2] = v;
      this.lutBytes[o + 3] = 255;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.lutBytes);

    const turns = ((Math.round((rotate90 || 0) / 90) % 4) + 4) % 4;
    const effW = turns % 2 ? rawH : rawW;
    const effH = turns % 2 ? rawW : rawH;
    const fit = clampPan(effW, effH, crop.sw, crop.sh, straightenDeg || 0, zoom || 1, panX || 0, panY || 0);

    // Transpose row-major matrix to column-major for WebGL1 uniformMatrix3fv
    const m = p.matrix;
    const colMat = new Float32Array([
      m[0], m[3], m[6],
      m[1], m[4], m[7],
      m[2], m[5], m[8],
    ]);

    gl.viewport(0, 0, cw, ch);
    gl.useProgram(this.program);
    gl.uniform1i(this.u.uTex, 0);
    gl.uniform1i(this.u.uLut, 1);
    gl.uniform2f(this.u.uOutSize, crop.sw, crop.sh);
    gl.uniform2f(this.u.uSrcSize, rawW, rawH);
    gl.uniform2f(this.u.uEffSize, effW, effH);
    gl.uniform1f(this.u.uTurns, turns);
    gl.uniform1f(this.u.uStraighten, ((straightenDeg || 0) * Math.PI) / 180);
    gl.uniform1f(this.u.uTotalScale, fit.totalScale);
    gl.uniform2f(this.u.uPan, fit.panX, fit.panY);
    gl.uniform2f(this.u.uFlip, mirrored ? -1 : 1, flipY ? -1 : 1);

    gl.uniform1f(this.u.uExposure, p.exposureMult);
    gl.uniform1f(this.u.uContrast, p.contrastFactor);
    gl.uniform1f(this.u.uHighlights, p.highlights);
    gl.uniform1f(this.u.uShadows, p.shadows);
    gl.uniform3f(this.u.uWb, p.wbR, p.wbG, p.wbB);
    gl.uniform1f(this.u.uVibrance, p.vibrance);
    gl.uniform1f(this.u.uSaturation, p.saturation);
    gl.uniform1f(this.u.uMonoMix, p.monoMix);
    gl.uniform3f(this.u.uLuma, p.luma[0], p.luma[1], p.luma[2]);
    gl.uniformMatrix3fv(this.u.uMatrix, false, colMat);
    gl.uniform3f(this.u.uSplitShadow, p.splitShadow[0], p.splitShadow[1], p.splitShadow[2]);
    gl.uniform3f(this.u.uSplitHighlight, p.splitHighlight[0], p.splitHighlight[1], p.splitHighlight[2]);
    gl.uniform1f(this.u.uGrain, p.grain);
    gl.uniform1f(this.u.uVignette, p.vignette);
    gl.uniform1f(this.u.uClarity, p.clarity);
    gl.uniform1f(this.u.uHalation, p.halation);

    gl.uniform1f(this.u.uSplitX, splitX);
    gl.uniform1f(this.u.uZebra, zebra ? 1 : 0);
    gl.uniform1f(this.u.uPeaking, peaking ? 1 : 0);
    gl.uniform1f(this.u.uTime, time);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  _render2d(source, state, cw, ch) {
    const ctx = this.ctx2d;
    if (!ctx) return;
    const { crop, mirrored, flipY, rotate90, straightenDeg, zoom, panX, panY, lookId, grade, splitX = -1 } = state;
    const graded = renderGradedCanvas(source, crop, mirrored, lookId, {
      grade, flipY, rotate90, straightenDeg, zoom, panX, panY, maxEdge: Math.max(cw, ch),
    });
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(graded, 0, 0, cw, ch);
    graded.width = 0;

    if (splitX >= 0 && splitX <= 1) {
      const orig = renderGradedCanvas(source, crop, mirrored, 'natural', {
        flipY, rotate90, straightenDeg, zoom, panX, panY, maxEdge: Math.max(cw, ch),
      });
      const cut = Math.round(cw * splitX);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cut, ch);
      ctx.clip();
      ctx.drawImage(orig, 0, 0, cw, ch);
      ctx.restore();
      orig.width = 0;
    }
  }

  destroy() {
    this.canvas?.removeEventListener?.('webglcontextlost', this._onContextLost);
    this.canvas?.removeEventListener?.('webglcontextrestored', this._onContextRestored);
    if (this._uploadCanvas) {
      this._uploadCanvas.width = 0;
      this._uploadCanvas = null;
    }
    if (this.gl) {
      try {
        if (this.tex) this.gl.deleteTexture(this.tex);
        if (this.lutTex) this.gl.deleteTexture(this.lutTex);
        if (this.buf) this.gl.deleteBuffer(this.buf);
        if (this.program) this.gl.deleteProgram(this.program);
      } catch {
        // ignore teardown errors
      }
      this.gl = null;
    }
    this.ctx2d = null;
    this.lastSource = null;
  }
}
