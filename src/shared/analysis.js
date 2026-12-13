/* Turns a sweep into things a person cares about: noise floor, detected
 * signals, which TV channels are on air, and open windows for mics.
 *
 * Cheap SDR dongles don't have a flat response: the noise floor slopes and
 * bulges across a wide scan. So everything here is measured against a LOCAL
 * noise floor (the baseline), worked out separately for every part of the
 * band, never one number for the whole scan. */
(function (root, factory) {
  const tv = (typeof module === 'object' && module.exports) ? require('./tv') : root.RFF;
  const m = factory(tv);
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.RFF = Object.assign(root.RFF || {}, m);
})(typeof self !== 'undefined' ? self : this, function (TV) {
  const freqAt = (sweep, i) => sweep.startMHz + i * sweep.stepMHz;
  const endOf = (sweep) => freqAt(sweep, sweep.values.length - 1);
  const r3 = (x) => Math.round(x * 1000) / 1000;

  // RTL2832U dongles use a 28.8 MHz crystal; its harmonics can show up as
  // false signals made inside the dongle itself.
  const SPUR_STEP = 28.8;
  function likelySpur(f) {
    const k = Math.round(f / SPUR_STEP);
    return Math.abs(f - k * SPUR_STEP) < 0.06;
  }

  function percentile(arr, p) {
    const a = arr.filter(Number.isFinite).slice().sort((x, y) => x - y);
    if (!a.length) return NaN;
    return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
  }

  /* Local noise floor for every bin.
   * 1. Split the scan into 0.5 MHz blocks; each block's quiet level is its
   *    15th percentile.
   * 2. A bin's floor is the 25th percentile of the block levels within
   *    ±15 MHz, so a 6-18 MHz TV block can't lift the floor under itself.
   * 3. Interpolate smoothly between block centres. */
  function baseline(sweep, opts) {
    const o = Object.assign({ blockMHz: 0.5, halfWindowMHz: 15 }, opts);
    const vals = sweep.values, n = vals.length;
    const per = Math.max(1, Math.round(o.blockMHz / sweep.stepMHz));
    const blocks = [];
    for (let s = 0; s < n; s += per) blocks.push(percentile(vals.slice(s, Math.min(n, s + per)), 0.15));
    const reach = Math.max(1, Math.round(o.halfWindowMHz / o.blockMHz));
    const floors = blocks.map((_, b) => percentile(blocks.slice(Math.max(0, b - reach), Math.min(blocks.length, b + reach + 1)), 0.25));
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const pos = i / per - 0.5;
      const b0 = Math.max(0, Math.min(floors.length - 1, Math.floor(pos)));
      const b1 = Math.min(floors.length - 1, b0 + 1);
      const t = Math.max(0, Math.min(1, pos - b0));
      out[i] = floors[b0] + (floors[b1] - floors[b0]) * t;
    }
    return out;
  }

  // One number for display: the typical local floor.
  function noiseFloor(sweep, base) { return percentile(base || baseline(sweep), 0.5); }

  /* TV channels on air: a digital TV signal is a flat 6 MHz plateau. A channel
   * counts when its middle 5 MHz sits well above the local floor across most
   * of the channel, and is flat (not a single spike). */
  function detectTv(sweep, opts) {
    const o = Object.assign({ aboveFloor: 6 }, opts);
    const base = o.base || baseline(sweep);
    const out = [];
    for (const c of TV.uhfChannels()) {
      if (c.lo < sweep.startMHz || c.hi > endOf(sweep)) continue;
      const lift = [];
      sweep.values.forEach((v, i) => { const f = freqAt(sweep, i); if (f >= c.lo + 0.5 && f <= c.hi - 0.5) lift.push(v - base[i]); });
      if (lift.length < 8) continue;
      const med = percentile(lift, 0.5);
      const busyShare = lift.filter((d) => d > o.aboveFloor).length / lift.length;
      const spread = percentile(lift, 0.85) - percentile(lift, 0.15);
      if (med > o.aboveFloor && busyShare > 0.8 && spread < 12) {
        const lv = sweep.values.filter((v, i) => { const f = freqAt(sweep, i); return f >= c.lo + 0.5 && f <= c.hi - 0.5; });
        out.push({ ch: c.ch, lo: c.lo, hi: c.hi, level: Math.round(percentile(lv, 0.5) * 10) / 10, lift: Math.round(med * 10) / 10, source: 'scan' });
      }
    }
    return out;
  }

  /* Signals: runs of bins above (local floor + threshold). Runs closer than
   * mergeMHz are one signal, so noise flicker isn't counted many times. */
  function detectSignals(sweep, opts) {
    const o = Object.assign({ aboveFloor: 10, tv: [], mergeMHz: 0.15 }, opts);
    const base = o.base || baseline(sweep);
    const vals = sweep.values;
    const runs = [];
    let start = -1;
    for (let i = 0; i <= vals.length; i++) {
      const busy = i < vals.length && vals[i] > base[i] + o.aboveFloor;
      if (busy && start < 0) start = i;
      if (!busy && start >= 0) { runs.push([start, i - 1]); start = -1; }
    }
    const gap = Math.round(o.mergeMHz / sweep.stepMHz);
    const merged = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] <= gap) last[1] = r[1]; else merged.push(r.slice());
    }
    const out = [];
    const tvSeen = new Set();
    for (const [a, b] of merged) {
      let pk = a;
      for (let k = a; k <= b; k++) if (vals[k] - base[k] > vals[pk] - base[pk]) pk = k;
      const f = freqAt(sweep, pk);
      const tvHit = o.tv.find((t) => f >= t.lo && f <= t.hi);
      if (tvHit) {
        if (tvSeen.has(tvHit.ch)) continue;
        tvSeen.add(tvHit.ch);
        out.push({ f: r3(f), lo: tvHit.lo, hi: tvHit.hi, width: 6, level: vals[pk], aboveFloor: Math.round((vals[pk] - base[pk]) * 10) / 10, type: 'TV · Ch ' + tvHit.ch, tv: true });
        continue;
      }
      const lo = freqAt(sweep, a), hi = freqAt(sweep, b);
      const width = hi - lo + sweep.stepMHz;
      let type = 'Unknown';
      if (width <= 0.4 && likelySpur(f)) type = 'Possible dongle spur';
      else if (width <= 0.4) type = 'Narrow carrier';
      else if (width >= 4) type = 'Wideband';
      out.push({ f: r3(f), lo, hi, width, level: vals[pk], aboveFloor: Math.round((vals[pk] - base[pk]) * 10) / 10, type, tv: false, spur: type === 'Possible dongle spur' });
    }
    return out;
  }

  /* Open windows: stretches below (local floor + threshold), kept clear of TV
   * channels (plus a guard) and of every detected signal (plus a guard). */
  function openWindows(sweep, opts) {
    const o = Object.assign({ aboveFloor: 10, tv: [], signals: [], reserved: TV.RESERVED, tvGuard: 0.25, signalGuard: 0.3, minWidth: 1 }, opts);
    const base = o.base || baseline(sweep);
    const blocked = (f) =>
      o.tv.some((t) => f > t.lo - o.tvGuard && f < t.hi + o.tvGuard) ||
      o.reserved.some((r) => f >= r.lo && f < r.hi) ||
      o.signals.some((s) => !s.tv && f > s.lo - o.signalGuard && f < s.hi + o.signalGuard);
    const out = [];
    let start = null, sum = 0, n = 0;
    const vals = sweep.values;
    for (let i = 0; i <= vals.length; i++) {
      const f = i < vals.length ? freqAt(sweep, i) : Infinity;
      const quiet = i < vals.length && vals[i] <= base[i] + o.aboveFloor && !blocked(f);
      if (quiet) { if (start === null) { start = f; sum = 0; n = 0; } sum += vals[i] - base[i]; n++; }
      if (!quiet && start !== null) {
        const end = freqAt(sweep, i - 1);
        if (end - start >= o.minWidth) out.push({ lo: r3(start), hi: r3(end), width: Math.round((end - start) * 100) / 100, best: Math.round(((start + end) / 2) * 40) / 40, avgLift: Math.round((sum / n) * 10) / 10 });
        start = null;
      }
    }
    return out.sort((a, b) => b.width - a.width);
  }

  function peakHold(prev, sweep) {
    if (!prev || prev.values.length !== sweep.values.length || prev.startMHz !== sweep.startMHz) return { startMHz: sweep.startMHz, stepMHz: sweep.stepMHz, values: sweep.values.slice() };
    return { startMHz: sweep.startMHz, stepMHz: sweep.stepMHz, values: prev.values.map((v, i) => Math.max(v, sweep.values[i])) };
  }

  // Full analysis used by the Scan screen and the Workbench.
  function analyze(sweep, opts) {
    const o = Object.assign({ aboveFloor: 10, manualTv: [] }, opts);
    const base = baseline(sweep);
    const scanTv = detectTv(sweep, { base });
    const tv = scanTv.slice();
    for (const ch of o.manualTv) if (!tv.some((t) => t.ch === ch)) { const r = TV.channelRange(ch); tv.push({ ch, lo: r.lo, hi: r.hi, level: NaN, source: 'manual' }); }
    tv.sort((a, b) => a.ch - b.ch);
    const signals = detectSignals(sweep, { aboveFloor: o.aboveFloor, tv, base });
    const windows = openWindows(sweep, { aboveFloor: o.aboveFloor, tv, signals, base });
    return { floor: noiseFloor(sweep, base), base, threshold: base.map((b) => b + o.aboveFloor), tv, signals, windows };
  }

  return { baseline, noiseFloor, detectTv, detectSignals, openWindows, peakHold, analyze, percentile, likelySpur };
});
