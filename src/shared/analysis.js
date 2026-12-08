/* Turns a sweep into things a person cares about: noise floor, detected
 * signals, which TV channels are on air, and open windows for mics. */
(function (root, factory) {
  const tv = (typeof module === 'object' && module.exports) ? require('./tv') : root.RFF;
  const m = factory(tv);
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.RFF = Object.assign(root.RFF || {}, m);
})(typeof self !== 'undefined' ? self : this, function (TV) {
  const freqAt = (sweep, i) => sweep.startMHz + i * sweep.stepMHz;
  const endOf = (sweep) => freqAt(sweep, sweep.values.length - 1);

  function percentile(arr, p) {
    const a = arr.filter(Number.isFinite).slice().sort((x, y) => x - y);
    if (!a.length) return NaN;
    return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
  }

  // Noise floor = 20th percentile. Robust even when a third of the band is busy.
  function noiseFloor(sweep) { return percentile(sweep.values, 0.2); }

  /* TV channels on air: a DTV signal is a flat 6 MHz plateau. A channel counts
   * as on air when the median of its middle 5 MHz sits well above the floor. */
  function detectTv(sweep, opts) {
    const o = Object.assign({ aboveFloor: 6 }, opts);
    const floor = noiseFloor(sweep);
    const out = [];
    for (const c of TV.uhfChannels()) {
      if (c.lo < sweep.startMHz || c.hi > endOf(sweep)) continue;
      const vals = [];
      sweep.values.forEach((v, i) => { const f = freqAt(sweep, i); if (f >= c.lo + 0.5 && f <= c.hi - 0.5) vals.push(v); });
      if (vals.length < 3) continue;
      const med = percentile(vals, 0.5);
      const busyShare = vals.filter((v) => v > floor + o.aboveFloor).length / vals.length;
      if (med > floor + o.aboveFloor && busyShare > 0.7) out.push({ ch: c.ch, lo: c.lo, hi: c.hi, level: Math.round(med * 10) / 10, source: 'scan' });
    }
    return out;
  }

  /* Every run of bins above the threshold becomes a signal. Wide runs that
   * line up with an on-air TV channel are labelled TV. */
  function detectSignals(sweep, opts) {
    const o = Object.assign({ aboveFloor: 10, tv: [] }, opts);
    const floor = noiseFloor(sweep);
    const th = floor + o.aboveFloor;
    const out = [];
    let start = -1;
    const vals = sweep.values;
    for (let i = 0; i <= vals.length; i++) {
      const busy = i < vals.length && vals[i] > th;
      if (busy && start < 0) start = i;
      if (!busy && start >= 0) {
        let pk = start;
        for (let k = start; k < i; k++) if (vals[k] > vals[pk]) pk = k;
        const lo = freqAt(sweep, start), hi = freqAt(sweep, i - 1);
        const f = freqAt(sweep, pk);
        const width = hi - lo + sweep.stepMHz;
        const tvHit = o.tv.find((t) => f >= t.lo && f <= t.hi);
        let type = 'Unknown';
        if (tvHit) type = 'TV · Ch ' + tvHit.ch;
        else if (width <= 0.4) type = 'Narrow carrier';
        else if (width >= 4) type = 'Wideband';
        out.push({ f: Math.round(f * 1000) / 1000, lo, hi, width, level: vals[pk], aboveFloor: Math.round((vals[pk] - floor) * 10) / 10, type, tv: !!tvHit });
        start = -1;
      }
    }
    // TV plateaus produce many runs; keep one entry per TV channel.
    const seen = new Set();
    return out.filter((s) => {
      if (!s.tv) return true;
      if (seen.has(s.type)) return false;
      seen.add(s.type);
      return true;
    });
  }

  /* Open windows: stretches below the threshold, kept clear of TV channels
   * (plus a guard) and of every detected signal (plus a guard). */
  function openWindows(sweep, opts) {
    const o = Object.assign({ aboveFloor: 10, tv: [], signals: [], reserved: TV.RESERVED, tvGuard: 0.25, signalGuard: 0.3, minWidth: 1 }, opts);
    const floor = noiseFloor(sweep);
    const th = floor + o.aboveFloor;
    const blocked = (f) =>
      o.tv.some((t) => f > t.lo - o.tvGuard && f < t.hi + o.tvGuard) ||
      o.reserved.some((r) => f >= r.lo && f < r.hi) ||
      o.signals.some((s) => !s.tv && f > s.lo - o.signalGuard && f < s.hi + o.signalGuard);
    const out = [];
    let start = null;
    const vals = sweep.values;
    for (let i = 0; i <= vals.length; i++) {
      const f = i < vals.length ? freqAt(sweep, i) : Infinity;
      const quiet = i < vals.length && vals[i] <= th && !blocked(f);
      if (quiet && start === null) start = f;
      if (!quiet && start !== null) {
        const end = freqAt(sweep, i - 1);
        if (end - start >= o.minWidth) {
          let sum = 0, n = 0;
          vals.forEach((v, k) => { const g = freqAt(sweep, k); if (g >= start && g <= end) { sum += v; n++; } });
          out.push({ lo: Math.round(start * 1000) / 1000, hi: Math.round(end * 1000) / 1000, width: Math.round((end - start) * 100) / 100, best: Math.round(((start + end) / 2) * 40) / 40, avg: n ? Math.round((sum / n) * 10) / 10 : NaN });
        }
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
    const floor = noiseFloor(sweep);
    const scanTv = detectTv(sweep);
    const tv = scanTv.slice();
    for (const ch of o.manualTv) if (!tv.some((t) => t.ch === ch)) { const r = TV.channelRange(ch); tv.push({ ch, lo: r.lo, hi: r.hi, level: NaN, source: 'manual' }); }
    tv.sort((a, b) => a.ch - b.ch);
    const signals = detectSignals(sweep, { aboveFloor: o.aboveFloor, tv });
    const windows = openWindows(sweep, { aboveFloor: o.aboveFloor, tv, signals });
    return { floor, threshold: floor + o.aboveFloor, tv, signals, windows };
  }

  return { noiseFloor, detectTv, detectSignals, openWindows, peakHold, analyze, percentile };
});
