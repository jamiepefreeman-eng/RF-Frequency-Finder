/* Parses rtl_power CSV output into whole sweeps.
 *
 * rtl_power prints one line per hop:
 *   date, time, Hz low, Hz high, Hz step, samples, dB, dB, dB ...
 * A sweep across a wide range is several hops with the same timestamp.
 * SweepAssembler collects hops and emits one sweep, resampled onto a fixed
 * frequency grid, each time a sweep completes. */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.RFF = Object.assign(root.RFF || {}, m);
})(typeof self !== 'undefined' ? self : this, function () {
  function parseLine(line) {
    const parts = line.split(',').map((s) => s.trim());
    if (parts.length < 7) return null;
    const hzLow = Number(parts[2]);
    const hzHigh = Number(parts[3]);
    const hzStep = Number(parts[4]);
    if (!isFinite(hzLow) || !isFinite(hzHigh) || !isFinite(hzStep) || hzStep <= 0) return null;
    const values = [];
    for (let i = 6; i < parts.length; i++) {
      const v = Number(parts[i]);
      values.push(isFinite(v) ? v : NaN);
    }
    return { stamp: parts[0] + ' ' + parts[1], hzLow, hzHigh, hzStep, values };
  }

  /* Resample a list of hops onto a uniform grid. Keeps the highest value that
   * lands in each output bin so narrow carriers are never averaged away. */
  function resample(hops, startMHz, endMHz, stepMHz) {
    const n = Math.max(2, Math.round((endMHz - startMHz) / stepMHz) + 1);
    const out = new Array(n).fill(NaN);
    for (const h of hops) {
      for (let i = 0; i < h.values.length; i++) {
        const v = h.values[i];
        if (!isFinite(v)) continue;
        const f = (h.hzLow + i * h.hzStep) / 1e6;
        const k = Math.round((f - startMHz) / stepMHz);
        if (k < 0 || k >= n) continue;
        if (!(out[k] >= v)) out[k] = v;
      }
    }
    // Fill gaps (bins no hop landed in) from neighbours.
    let last = NaN;
    for (let k = 0; k < n; k++) { if (isFinite(out[k])) last = out[k]; else if (isFinite(last)) out[k] = last; }
    last = NaN;
    for (let k = n - 1; k >= 0; k--) { if (isFinite(out[k])) last = out[k]; else if (isFinite(last)) out[k] = last; }
    return { startMHz, stepMHz, values: out.map((v) => (isFinite(v) ? Math.round(v * 10) / 10 : -120)) };
  }

  class SweepAssembler {
    constructor(startMHz, endMHz, stepMHz, onSweep) {
      this.startMHz = startMHz;
      this.endMHz = endMHz;
      this.stepMHz = stepMHz;
      this.onSweep = onSweep;
      this.hops = [];
      this.stamp = null;
      this.lastLow = -Infinity;
      this.buffer = '';
    }

    // Feed raw stdout text; it may contain partial lines.
    write(chunk) {
      this.buffer += chunk;
      let nl;
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl);
        this.buffer = this.buffer.slice(nl + 1);
        this.pushLine(line);
      }
    }

    pushLine(line) {
      const hop = parseLine(line);
      if (!hop) return;
      const newSweep = this.hops.length && (hop.stamp !== this.stamp || hop.hzLow <= this.lastLow);
      if (newSweep) this.flush();
      this.stamp = hop.stamp;
      this.lastLow = hop.hzLow;
      this.hops.push(hop);
    }

    flush() {
      if (!this.hops.length) return;
      const sweep = resample(this.hops, this.startMHz, this.endMHz, this.stepMHz);
      sweep.time = Date.now();
      this.hops = [];
      this.lastLow = -Infinity;
      this.onSweep(sweep);
    }
  }

  return { parseLine, resample, SweepAssembler };
});
