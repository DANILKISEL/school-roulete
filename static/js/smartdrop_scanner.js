/**
 * SmartDropScanner.js (v2) — Perspective & Rotation-Invariant 3x3 Matrix Card Reader
 * Zero dependencies. Optimized for Intel Celeron N4020 (320x240 stream, 6 FPS, auto-stop on lock).
 */
class SmartDropScanner {
  constructor(options = {}) {
    this.videoEl = options.videoElement;
    this.canvasEl = options.canvasElement || null;
    this.onDetected = options.onDetected || (() => {});
    this.onStatus = options.onStatus || (() => {});
    this.onError = options.onError || ((err) => console.error(err));

    this.fps = options.fps || 6;
    this.holdFrames = options.holdFrames || 2;
    this.handDrawnMode = options.handDrawnMode !== undefined ? options.handDrawnMode : true;

    this.stream = null;
    this.timer = null;
    this.lastCode = null;
    this.matchStreak = 0;
    this.isRunning = false;

    // 160x160 processing buffer for fast connected-components & bilinear unwarping
    this.W = 160;
    this.H = 160;
    this.procCanvas = document.createElement('canvas');
    this.procCanvas.width = this.W;
    this.procCanvas.height = this.H;
    this.procCtx = this.procCanvas.getContext('2d', { willReadFrequently: true });
  }

  /**
   * Starts the low-resolution webcam stream and begins frame analysis.
   */
  async start() {
    if (this.isRunning) return;
    this.onStatus('⏳ Requesting webcam access...');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          facingMode: 'user'
        },
        audio: false
      });

      this.videoEl.srcObject = this.stream;
      await this.videoEl.play();
      this.isRunning = true;
      this.lastCode = null;
      this.matchStreak = 0;
      this.onStatus('🔍 Hold your 3×3 matrix card up to the camera...');

      this.timer = setInterval(() => this._processFrame(), Math.round(1000 / this.fps));
    } catch (err) {
      this.onError(err);
    }
  }

  /**
   * Stops the scanning loop and releases all camera hardware tracks to save CPU/RAM.
   */
  stop() {
    this.isRunning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    if (this.canvasEl) {
      const ctx = this.canvasEl.getContext('2d');
      ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    }
  }

  /**
   * Plays a short Web Audio API confirmation beep upon successful lock.
   */
  _beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } catch (_) {
      // Ignore audio errors if blocked by browser autoplay policy
    }
  }

  /**
   * Captures a video frame, thresholds it, finds the outer square border, and decodes the 3x3 cells.
   */
  _processFrame() {
    if (!this.isRunning || !this.videoEl || this.videoEl.readyState < 2) return;

    const vw = this.videoEl.videoWidth;
    const vh = this.videoEl.videoHeight;
    if (!vw || !vh) return;

    // Center-square crop matching CSS object-fit: cover
    const side = Math.min(vw, vh);
    const sx = Math.floor((vw - side) / 2);
    const sy = Math.floor((vh - side) / 2);

    this.procCtx.drawImage(this.videoEl, sx, sy, side, side, 0, 0, this.W, this.H);
    const rgba = this.procCtx.getImageData(0, 0, this.W, this.H).data;

    // 1. Grayscale conversion + adaptive threshold
    const gray = new Uint8Array(this.W * this.H);
    let sumAll = 0;
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      const l = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
      gray[p] = l;
      sumAll += l;
    }
    const meanLuma = sumAll / (this.W * this.H);

    const bin = new Uint8Array(this.W * this.H);
    const thresh = Math.max(55, Math.min(185, meanLuma * 0.82));
    for (let p = 0; p < gray.length; p++) {
      bin[p] = gray[p] < thresh ? 1 : 0;
    }

    // 2. Connected-components search for the thick black outer square border
    const visited = new Uint8Array(this.W * this.H);
    const stack = new Int32Array(this.W * this.H);
    let bestQuad = null;
    let bestArea = 0;

    for (let y = 4; y < this.H - 4; y += 2) {
      for (let x = 4; x < this.W - 4; x += 2) {
        const startIdx = y * this.W + x;
        if (bin[startIdx] === 0 || visited[startIdx]) continue;

        let sp = 0;
        stack[sp++] = startIdx;
        visited[startIdx] = 1;

        let minX = x, maxX = x, minY = y, maxY = y;
        let pixelCount = 0;

        // Extreme corner points for tilted/rotated quadrilaterals
        let tl = { x, y, val: x + y };
        let tr = { x, y, val: x - y };
        let br = { x, y, val: x + y };
        let bl = { x, y, val: x - y };

        while (sp > 0) {
          const idx = stack[--sp];
          const cx = idx % this.W;
          const cy = (idx / this.W) | 0;
          pixelCount++;

          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          const s = cx + cy;
          const d = cx - cy;
          if (s < tl.val) tl = { x: cx, y: cy, val: s };
          if (d > tr.val) tr = { x: cx, y: cy, val: d };
          if (s > br.val) br = { x: cx, y: cy, val: s };
          if (d < bl.val) bl = { x: cx, y: cy, val: d };

          if (cx > 1 && bin[idx - 1] && !visited[idx - 1]) {
            visited[idx - 1] = 1;
            stack[sp++] = idx - 1;
          }
          if (cx < this.W - 2 && bin[idx + 1] && !visited[idx + 1]) {
            visited[idx + 1] = 1;
            stack[sp++] = idx + 1;
          }
          if (cy > 1 && bin[idx - this.W] && !visited[idx - this.W]) {
            visited[idx - this.W] = 1;
            stack[sp++] = idx - this.W;
          }
          if (cy < this.H - 2 && bin[idx + this.W] && !visited[idx + this.W]) {
            visited[idx + this.W] = 1;
            stack[sp++] = idx + this.W;
          }
        }

        const bw = maxX - minX;
        const bh = maxY - minY;
        const bboxArea = bw * bh;

        if (bw < 32 || bh < 32 || bw > 154 || bh > 154) continue;
        const aspect = bw / bh;
        if (aspect < 0.52 || aspect > 1.9) continue;

        const fillRatio = pixelCount / bboxArea;
        if (fillRatio < 0.13 || fillRatio > 0.68) continue;

        const quad = [tl, tr, br, bl];
        const decoded = this._decodeFromQuad(gray, quad);
        if (decoded && bboxArea > bestArea) {
          bestArea = bboxArea;
          bestQuad = { quad, ...decoded };
        }
      }
    }

    if (!bestQuad) {
      this._drawOverlay(null);
      this.matchStreak = 0;
      return;
    }

    const { quad, bits, codeStr } = bestQuad;
    this._drawOverlay(quad);

    if (codeStr === this.lastCode) {
      this.matchStreak++;
      this.onStatus(`⚡ Locking: ${codeStr} (${this.matchStreak}/${this.holdFrames})...`);
      if (this.matchStreak >= this.holdFrames) {
        this._beep();
        this.stop();
        this.onDetected(codeStr, bits);
      }
    } else {
      this.lastCode = codeStr;
      this.matchStreak = 1;
    }
  }

  /**
   * Bilinear interpolation mapping normalized (u, v) coordinates [0..1] onto the detected quad.
   */
  _mapUV(quad, u, v) {
    const [tl, tr, br, bl] = quad;
    const topX = tl.x + (tr.x - tl.x) * u;
    const topY = tl.y + (tr.y - tl.y) * u;
    const botX = bl.x + (br.x - bl.x) * u;
    const botY = bl.y + (br.y - bl.y) * u;
    return {
      x: Math.round(topX + (botX - topX) * v),
      y: Math.round(topY + (botY - topY) * v)
    };
  }

  /**
   * Samples average grayscale brightness in a square patch around a point.
   */
  _samplePatch(gray, pt, r = 1) {
    let sum = 0;
    let cnt = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const xx = Math.max(0, Math.min(this.W - 1, pt.x + dx));
        const yy = Math.max(0, Math.min(this.H - 1, pt.y + dy));
        sum += gray[yy * this.W + xx];
        cnt++;
      }
    }
    return sum / cnt;
  }

  /**
   * Validates the white quiet zone, detects rotation via the corner triangle, and reads the 9 cells.
   */
  _decodeFromQuad(gray, quad) {
    // White quiet-zone ring inside the black border
    const whitePts = [
      [0.50, 0.095], [0.50, 0.905], [0.095, 0.50], [0.905, 0.50],
      [0.88, 0.12],  [0.12, 0.88],  [0.88, 0.88]
    ];
    // Outer black border points
    const borderPts = [
      [0.50, 0.03], [0.50, 0.97], [0.03, 0.50], [0.97, 0.50]
    ];

    const whiteVals = whitePts.map(([u, v]) => this._samplePatch(gray, this._mapUV(quad, u, v), 1));
    const borderVals = borderPts.map(([u, v]) => this._samplePatch(gray, this._mapUV(quad, u, v), 1));

    const minWhite = Math.min(...whiteVals);
    const avgWhite = whiteVals.reduce((a, b) => a + b, 0) / whiteVals.length;
    const maxBorder = Math.max(...borderVals);

    const minWhiteReq = this.handDrawnMode ? 88 : 105;
    const minContrastReq = this.handDrawnMode ? 32 : 42;

    if (minWhite < minWhiteReq || (avgWhite - maxBorder) < minContrastReq) {
      return null;
    }

    // Detect orientation corner triangle (0°, 90°, 180°, 270°)
    const cornerUVs = [
      [0.105, 0.105],
      [0.895, 0.105],
      [0.895, 0.895],
      [0.105, 0.895]
    ];
    const cornerLumas = cornerUVs.map(([u, v]) => this._samplePatch(gray, this._mapUV(quad, u, v), 1));
    let rotIdx = 0;
    for (let i = 1; i < 4; i++) {
      if (cornerLumas[i] < cornerLumas[rotIdx]) rotIdx = i;
    }

    // Sample 9 inner cells
    const gridUV = [0.248, 0.500, 0.752];
    const rawBits = [];
    const midThresh = (avgWhite + maxBorder) * 0.52;

    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const pt = this._mapUV(quad, gridUV[c], gridUV[r]);
        const val = this._samplePatch(gray, pt, 2);
        rawBits.push(val < midThresh ? 1 : 0);
      }
    }

    const bits = this._unrotate3x3(rawBits, rotIdx);
    const numVal = parseInt(bits.join(''), 2);

    if (numVal <= 0 || numVal >= 511) return null;

    return {
      bits,
      codeStr: `GRID-${String(numVal).padStart(3, '0')}`
    };
  }

  /**
   * Rotates a 9-element 3x3 array back to canonical top-left orientation.
   */
  _unrotate3x3(b, rotIdx) {
    if (rotIdx === 0) return b;
    if (rotIdx === 1) return [b[2], b[5], b[8], b[1], b[4], b[7], b[0], b[3], b[6]];
    if (rotIdx === 2) return [b[8], b[7], b[6], b[5], b[4], b[3], b[2], b[1], b[0]];
    return [b[6], b[3], b[0], b[7], b[4], b[1], b[8], b[5], b[2]];
  }

  /**
   * Draws a real-time green bounding polygon over the detected card on the overlay canvas.
   */
  _drawOverlay(quad) {
    if (!this.canvasEl) return;
    const ctx = this.canvasEl.getContext('2d');
    const w = this.canvasEl.width;
    const h = this.canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    if (!quad) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(w * 0.18, h * 0.18, w * 0.64, h * 0.64);
      ctx.setLineDash([]);
      return;
    }

    const sx = w / this.W;
    const sy = h / this.H;
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(quad[0].x * sx, quad[0].y * sy);
    ctx.lineTo(quad[1].x * sx, quad[1].y * sy);
    ctx.lineTo(quad[2].x * sx, quad[2].y * sy);
    ctx.lineTo(quad[3].x * sx, quad[3].y * sy);
    ctx.closePath();
    ctx.stroke();
  }
}

window.SmartDropScanner = SmartDropScanner;
