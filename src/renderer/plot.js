/* Canvas drawing: spectrum plot, waterfall, and the workbench plan view. */
(function () {
  const C = {
    bg: '#0E0E0E', grid: '#242424', axis: '#8A8A8A', live: '#F1F1F1', peak: '#6B6B6B',
    tvFill: 'rgba(76,141,219,0.20)', tvLine: '#4C8DDB', tvText: '#9EC3F0',
    openFill: 'rgba(92,200,168,0.12)', openLine: '#5CC8A8', mine: '#CF8035', imd: '#A3A3A3', th: '#CF8035'
  };
  const FONT = '11px "SF Mono", ui-monospace, Menlo, Consolas, monospace';

  function fit(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(10, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(10, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { dpr, w, h };
  }

  function niceStep(span, target) {
    const raw = span / target;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) return m * p;
    return 10 * p;
  }

  function ramp(t) {
    t = Math.max(0, Math.min(1, t));
    const S = [[18, 18, 18], [30, 58, 95], [76, 141, 219], [207, 128, 53], [241, 241, 241]];
    const k = t * 4, i = Math.min(3, Math.floor(k)), u = k - i;
    return [0, 1, 2].map((n) => Math.round(S[i][n] + (S[i + 1][n] - S[i][n]) * u));
  }

  /* Put each label in the first row where it doesn't overlap the one before.
   * items: [{x, w}] -> row number per item (in the given order). */
  function packRows(items, gap, maxRows) {
    const order = items.map((it, i) => i).sort((a, b) => items[a].x - items[b].x);
    const ends = [], rows = new Array(items.length).fill(0);
    for (const i of order) {
      let r = ends.findIndex((e) => e + gap <= items[i].x);
      if (r < 0) r = ends.length < maxRows ? ends.length : ends.indexOf(Math.min(...ends));
      ends[r] = items[i].x + items[i].w;
      rows[i] = r;
    }
    return rows;
  }

  // ---------------------------------------------------------------- Spectrum
  class SpectrumPlot {
    constructor(canvas, onHover) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onHover = onHover || (() => {});
      this.data = null;
      this.view = null;      // {lo, hi} MHz
      this.full = null;      // full range
      this.hoverX = null;
      this.onViewChange = () => {};
      this.bind();
      new ResizeObserver(() => this.draw()).observe(canvas);
    }

    setRange(lo, hi) {
      if (!this.full || this.full.lo !== lo || this.full.hi !== hi) {
        this.full = { lo, hi };
        this.view = { lo, hi };
        this.onViewChange(this.view);
      }
    }

    setData(d) { this.data = d; this.draw(); }

    plotRect() {
      const { dpr, w, h } = fit(this.canvas);
      return { dpr, w, h, x0: 46 * dpr, x1: w - 10 * dpr, y0: 10 * dpr, y1: h - 24 * dpr };
    }

    xOf(f, r) { return r.x0 + (f - this.view.lo) / (this.view.hi - this.view.lo) * (r.x1 - r.x0); }
    fOf(x, r) { return this.view.lo + (x - r.x0) / (r.x1 - r.x0) * (this.view.hi - this.view.lo); }

    bind() {
      const c = this.canvas;
      let drag = null;
      c.addEventListener('wheel', (e) => {
        if (!this.view) return;
        e.preventDefault();
        const r = this.plotRect();
        const f = this.fOf(e.offsetX * r.dpr, r);
        const k = e.deltaY > 0 ? 1.25 : 0.8;
        let lo = f - (f - this.view.lo) * k, hi = f + (this.view.hi - f) * k;
        if (hi - lo < 0.5) return;
        lo = Math.max(this.full.lo, lo); hi = Math.min(this.full.hi, hi);
        this.view = { lo, hi };
        this.onViewChange(this.view);
        this.draw();
      }, { passive: false });
      c.addEventListener('mousedown', (e) => { drag = { x: e.offsetX, lo: this.view && this.view.lo, hi: this.view && this.view.hi }; });
      window.addEventListener('mouseup', () => { drag = null; });
      c.addEventListener('mousemove', (e) => {
        if (!this.view) return;
        const r = this.plotRect();
        if (drag && drag.lo !== undefined) {
          const span = drag.hi - drag.lo;
          let d = (drag.x - e.offsetX) * r.dpr / (r.x1 - r.x0) * span;
          d = Math.max(this.full.lo - drag.lo, Math.min(this.full.hi - drag.hi, d));
          this.view = { lo: drag.lo + d, hi: drag.hi + d };
          this.onViewChange(this.view);
        }
        this.hoverX = e.offsetX * r.dpr;
        this.draw();
      });
      c.addEventListener('mouseleave', () => { this.hoverX = null; this.onHover(null); this.draw(); });
      c.addEventListener('dblclick', () => { if (this.full) { this.view = Object.assign({}, this.full); this.onViewChange(this.view); this.draw(); } });
    }

    valueAt(sweep, f) {
      if (!sweep) return NaN;
      const i = Math.round((f - sweep.startMHz) / sweep.stepMHz);
      return sweep.values[i];
    }

    draw() {
      const ctx = this.ctx, r = this.plotRect();
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, r.w, r.h);
      const d = this.data;
      if (!d || !d.live || !this.view) {
        ctx.fillStyle = C.axis; ctx.font = FONT.replace('11px', (13 * r.dpr) + 'px');
        ctx.fillText('No scan yet. Press Start scan (or try Demo mode).', r.x0 + 10 * r.dpr, r.h / 2);
        return;
      }
      const a = d.analysis;
      // Y scale from the data.
      const src = d.layers.peak && d.peak ? d.peak.values : d.live.values;
      let vmax = -Infinity; for (const v of src) if (v > vmax) vmax = v;
      let bmin = Infinity; for (const b of a.base) if (b < bmin) bmin = b;
      const ymin = Math.floor((bmin - 8) / 10) * 10;
      const ymax = Math.max(ymin + 40, Math.ceil((vmax + 5) / 10) * 10);
      const yOf = (v) => r.y1 - (v - ymin) / (ymax - ymin) * (r.y1 - r.y0);

      ctx.save();
      ctx.beginPath(); ctx.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); ctx.clip();
      // Grid
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
      for (let v = ymin; v <= ymax; v += 10) { const y = Math.round(yOf(v)) + 0.5; ctx.beginPath(); ctx.moveTo(r.x0, y); ctx.lineTo(r.x1, y); ctx.stroke(); }
      const step = niceStep(this.view.hi - this.view.lo, 10);
      for (let f = Math.ceil(this.view.lo / step) * step; f <= this.view.hi; f += step) { const x = Math.round(this.xOf(f, r)) + 0.5; ctx.beginPath(); ctx.moveTo(x, r.y0); ctx.lineTo(x, r.y1); ctx.stroke(); }
      // Open windows
      if (d.layers.open) for (const w of a.windows) {
        const x0 = this.xOf(w.lo, r), x1 = this.xOf(w.hi, r);
        ctx.fillStyle = C.openFill; ctx.fillRect(x0, r.y0, x1 - x0, r.y1 - r.y0);
        ctx.setLineDash([4 * r.dpr, 4 * r.dpr]); ctx.strokeStyle = C.openLine;
        ctx.beginPath(); ctx.moveTo(x0 + 0.5, r.y0); ctx.lineTo(x0 + 0.5, r.y1); ctx.moveTo(x1 - 0.5, r.y0); ctx.lineTo(x1 - 0.5, r.y1); ctx.stroke();
        ctx.setLineDash([]);
      }
      // TV channels
      if (d.layers.tv) for (const t of a.tv) {
        const x0 = this.xOf(t.lo, r), x1 = this.xOf(t.hi, r);
        ctx.fillStyle = C.tvFill; ctx.fillRect(x0, r.y0, x1 - x0, r.y1 - r.y0);
        ctx.fillStyle = C.tvLine; ctx.fillRect(x0, r.y0, x1 - x0, 3 * r.dpr);
        ctx.font = 'bold ' + FONT.replace('11px', (10 * r.dpr) + 'px'); const tl = 'CH ' + t.ch + (t.source === 'manual' ? '*' : ''); if (ctx.measureText(tl).width + 8 * r.dpr < x1 - x0) { ctx.fillStyle = C.tvText; ctx.fillText(tl, x0 + 4 * r.dpr, r.y0 + 16 * r.dpr); }
      }
      // IMD products
      if (d.layers.imd && d.imd) {
        ctx.strokeStyle = C.imd; ctx.setLineDash([3 * r.dpr, 3 * r.dpr]);
        for (const f of d.imd) { const x = Math.round(this.xOf(f, r)) + 0.5; ctx.beginPath(); ctx.moveTo(x, r.y1 - (r.y1 - r.y0) * 0.35); ctx.lineTo(x, r.y1); ctx.stroke(); }
        ctx.setLineDash([]);
      }
      // Traces
      const trace = (sw, color, width) => {
        ctx.strokeStyle = color; ctx.lineWidth = width * r.dpr; ctx.beginPath();
        const i0 = Math.max(0, Math.floor((this.view.lo - sw.startMHz) / sw.stepMHz) - 1);
        const i1 = Math.min(sw.values.length - 1, Math.ceil((this.view.hi - sw.startMHz) / sw.stepMHz) + 1);
        const perPx = (i1 - i0) / (r.x1 - r.x0);
        if (perPx > 2) {
          // Many bins per pixel: draw min/max per column so peaks are never lost.
          for (let x = Math.floor(r.x0); x <= r.x1; x++) {
            const a0 = Math.max(i0, Math.floor(i0 + (x - r.x0) * perPx)), a1 = Math.min(i1, Math.floor(i0 + (x + 1 - r.x0) * perPx));
            let mn = Infinity, mx = -Infinity;
            for (let i = a0; i <= a1; i++) { const v = sw.values[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
            if (mx === -Infinity) continue;
            ctx.moveTo(x, yOf(mn)); ctx.lineTo(x, yOf(mx) - 0.5);
          }
        } else {
          for (let i = i0; i <= i1; i++) { const x = this.xOf(sw.startMHz + i * sw.stepMHz, r), y = yOf(sw.values[i]); if (i === i0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        }
        ctx.stroke();
      };
      if (d.layers.peak && d.peak) trace(d.peak, C.peak, 1);
      trace(d.live, C.live, 1.3);
      // Threshold: follows the local noise floor across the band.
      ctx.strokeStyle = C.th; ctx.lineWidth = 1; ctx.setLineDash([5 * r.dpr, 5 * r.dpr]);
      ctx.beginPath();
      const sw0 = d.live, st = Math.max(1, Math.floor(a.threshold.length / 400));
      for (let i = 0; i < a.threshold.length; i += st) { const x = this.xOf(sw0.startMHz + i * sw0.stepMHz, r), y = yOf(a.threshold[i]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke(); ctx.setLineDash([]);
      // My frequencies
      if (d.layers.mine && d.mine) {
        ctx.font = 'bold ' + FONT.replace('11px', (11 * r.dpr) + 'px');
        const items = d.mine.map((m) => {
          const x = Math.round(this.xOf(m.f, r));
          const label = m.label + ' ' + m.f.toFixed(3);
          const w = ctx.measureText(label).width + 10 * r.dpr;
          return { x: Math.min(x + 4 * r.dpr, r.x1 - w), w, cx: x, label };
        });
        const rows = packRows(items, 4 * r.dpr, 6);
        items.forEach((it, n) => {
          if (it.cx < r.x0 || it.cx > r.x1) return;
          const ly = r.y0 + (24 + rows[n] * 20) * r.dpr;
          ctx.fillStyle = C.mine; ctx.fillRect(it.cx - 1 * r.dpr, ly, 2.5 * r.dpr, r.y1 - ly);
          ctx.fillRect(it.x, ly, it.w, 17 * r.dpr);
          ctx.fillStyle = '#121212'; ctx.fillText(it.label, it.x + 5 * r.dpr, ly + 12.5 * r.dpr);
        });
      }
      // Hover
      if (this.hoverX !== null && this.hoverX >= r.x0 && this.hoverX <= r.x1) {
        const f = this.fOf(this.hoverX, r);
        ctx.strokeStyle = '#555'; ctx.beginPath(); ctx.moveTo(this.hoverX + 0.5, r.y0); ctx.lineTo(this.hoverX + 0.5, r.y1); ctx.stroke();
        const v = this.valueAt(d.live, f), pk = this.valueAt(d.peak, f);
        this.onHover({ f, v, pk });
      }
      ctx.restore();
      // Axes labels
      ctx.fillStyle = C.axis; ctx.font = FONT.replace('11px', (11 * r.dpr) + 'px'); ctx.textAlign = 'right';
      for (let v = ymin; v <= ymax; v += 10) ctx.fillText(String(v), r.x0 - 6 * r.dpr, yOf(v) + 4 * r.dpr);
      ctx.textAlign = 'center';
      for (let f = Math.ceil(this.view.lo / step) * step; f <= this.view.hi + 1e-9; f += step) ctx.fillText(+f.toFixed(3) + '', this.xOf(f, r), r.h - 7 * r.dpr);
      ctx.textAlign = 'left';
    }
  }

  // ---------------------------------------------------------------- Waterfall
  class Waterfall {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.rows = [];         // newest first
      this.max = 90;
      this.view = null;
      this.scale = { lo: -100, hi: -50 };
      this.buf = document.createElement('canvas');
      new ResizeObserver(() => this.redraw()).observe(canvas);
    }
    clear() { this.rows = []; this.redraw(); }
    setView(v) { this.view = v; this.redraw(); }
    setScale(floor) { this.scale = { lo: floor - 3, hi: floor + 45 }; }
    push(sweep) {
      this.rows.unshift(sweep);
      if (this.rows.length > this.max) this.rows.pop();
      const { w } = fit(this.canvas);
      if (this.buf.width !== w || this.buf.height !== this.max) { this.redraw(); return; }
      const b = this.buf.getContext('2d');
      b.drawImage(this.buf, 0, 1);
      this.paintRow(b, sweep, 0, w);
      this.blit();
    }
    paintRow(b, sweep, y, w) {
      if (!this.view) return;
      const img = b.createImageData(w, 1);
      const span = this.view.hi - this.view.lo;
      for (let x = 0; x < w; x++) {
        const fa = this.view.lo + x / w * span, fb = this.view.lo + (x + 1) / w * span;
        const i0 = Math.max(0, Math.floor((fa - sweep.startMHz) / sweep.stepMHz));
        const i1 = Math.min(sweep.values.length - 1, Math.max(i0, Math.floor((fb - sweep.startMHz) / sweep.stepMHz)));
        let v = -Infinity; for (let i = i0; i <= i1; i++) if (sweep.values[i] > v) v = sweep.values[i];
        const c = ramp((v - this.scale.lo) / (this.scale.hi - this.scale.lo));
        img.data[x * 4] = c[0]; img.data[x * 4 + 1] = c[1]; img.data[x * 4 + 2] = c[2]; img.data[x * 4 + 3] = 255;
      }
      b.putImageData(img, 0, y);
    }
    redraw() {
      const { w } = fit(this.canvas);
      this.buf.width = w; this.buf.height = this.max;
      const b = this.buf.getContext('2d');
      b.fillStyle = '#121212'; b.fillRect(0, 0, w, this.max);
      this.rows.forEach((s, y) => this.paintRow(b, s, y, w));
      this.blit();
    }
    blit() {
      const { w, h } = fit(this.canvas);
      this.ctx.imageSmoothingEnabled = false;
      this.ctx.drawImage(this.buf, 0, 0, w, this.max, 0, 0, w, h);
    }
  }

  // ---------------------------------------------------------------- Plan view
  function drawPlan(canvas, p) {
    const { dpr, w, h } = fit(canvas);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    if (!p || !p.bands.length) {
      ctx.fillStyle = C.axis; ctx.font = FONT.replace('11px', (13 * dpr) + 'px');
      ctx.fillText('Add equipment to see the plan.', 16 * dpr, h / 2);
      return;
    }
    const lo = Math.min(...p.bands.map((b) => b.lo)) - 2, hi = Math.max(...p.bands.map((b) => b.hi)) + 2;
    const x0 = 10 * dpr, x1 = w - 10 * dpr;
    const xOf = (f) => x0 + (f - lo) / (hi - lo) * (x1 - x0);
    const bandRows = p.bands.length * 16 * dpr;
    const top = 8 * dpr, axisY = h - 20 * dpr, plotBottom = axisY - bandRows - 8 * dpr;
    // TV
    for (const t of p.tv) {
      if (t.hi < lo || t.lo > hi) continue;
      ctx.fillStyle = C.tvFill; ctx.fillRect(xOf(t.lo), top, xOf(t.hi) - xOf(t.lo), plotBottom - top);
      ctx.fillStyle = C.tvLine; ctx.fillRect(xOf(t.lo), top, xOf(t.hi) - xOf(t.lo), 3 * dpr);
      ctx.fillStyle = C.tvText; ctx.font = 'bold ' + FONT.replace('11px', (10 * dpr) + 'px'); ctx.fillText('CH ' + t.ch, xOf(t.lo) + 3 * dpr, top + 15 * dpr);
    }
    // Scanned signals
    ctx.fillStyle = '#E0E0E0';
    for (const s of p.signals) if (!s.tv && s.f >= lo && s.f <= hi) ctx.fillRect(xOf(s.f) - 0.5 * dpr, plotBottom - 40 * dpr, 1.5 * dpr, 40 * dpr);
    // IMD
    ctx.strokeStyle = C.imd; ctx.setLineDash([3 * dpr, 3 * dpr]);
    for (const f of p.imd) if (f >= lo && f <= hi) { const x = Math.round(xOf(f)) + 0.5; ctx.beginPath(); ctx.moveTo(x, plotBottom - 55 * dpr); ctx.lineTo(x, plotBottom); ctx.stroke(); }
    ctx.setLineDash([]);
    // Carriers
    ctx.font = 'bold ' + FONT.replace('11px', (11 * dpr) + 'px');
    const items = p.carriers.map((c) => {
      const x = Math.round(xOf(c.f)), label = c.label + ' ' + c.f.toFixed(3);
      const w = ctx.measureText(label).width + 10 * dpr;
      return { x: Math.min(x + 4 * dpr, x1 - w), w, cx: x, label };
    });
    const rows = packRows(items, 4 * dpr, 5);
    items.forEach((it, n) => {
      const ly = top + 22 * dpr + rows[n] * 19 * dpr;
      ctx.fillStyle = C.mine; ctx.fillRect(it.cx - 1 * dpr, ly, 2.5 * dpr, plotBottom - ly);
      ctx.fillRect(it.x, ly, it.w, 16 * dpr);
      ctx.fillStyle = '#121212'; ctx.fillText(it.label, it.x + 5 * dpr, ly + 12 * dpr);
    });
    // Band coverage
    ctx.font = FONT.replace('11px', (11 * dpr) + 'px');
    p.bands.forEach((b, i) => {
      const y = plotBottom + 8 * dpr + i * 16 * dpr;
      ctx.fillStyle = '#2E2E2E'; ctx.fillRect(xOf(b.lo), y, xOf(b.hi) - xOf(b.lo), 10 * dpr);
      ctx.strokeStyle = '#444'; ctx.strokeRect(xOf(b.lo) + 0.5, y + 0.5, xOf(b.hi) - xOf(b.lo), 10 * dpr);
      ctx.fillStyle = C.axis;
      const tx = xOf(b.hi) + 6 * dpr;
      ctx.fillText(b.label, tx + ctx.measureText(b.label).width > x1 ? xOf(b.lo) - ctx.measureText(b.label).width - 6 * dpr : tx, y + 9 * dpr);
    });
    // Axis
    ctx.fillStyle = C.axis; ctx.textAlign = 'center';
    const step = niceStep(hi - lo, 10);
    for (let f = Math.ceil(lo / step) * step; f <= hi; f += step) ctx.fillText(+f.toFixed(2) + '', xOf(f), h - 6 * dpr);
    ctx.textAlign = 'left';
  }

  window.Plots = { SpectrumPlot, Waterfall, drawPlan };
})();
