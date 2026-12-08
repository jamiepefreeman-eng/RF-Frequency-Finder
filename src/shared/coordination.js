/* Frequency coordination: picks a frequency for every mic and in-ear channel
 * so that none of them land on TV, on scanned signals, too close to each
 * other, or on an intermodulation (IMD) product of the others.
 *
 * IMD: when two transmitters are on a and b, nearby equipment creates new
 * signals at 2a-b and 2b-a (3rd order) and 3a-2b, 3b-2a (5th order). A
 * receiver tuned to one of those hears interference. */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.RFF = Object.assign(root.RFF || {}, m);
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = {
    spacingMic: 0.35,   // MHz between two mic carriers
    spacingIem: 0.6,    // MHz from an in-ear carrier to anything
    imd3Guard: 0.1,     // MHz clearance from 3rd-order products
    imd5Guard: 0.05,    // MHz clearance from 5th-order products
    tvGuard: 0.25,      // MHz clearance from a TV channel edge
    signalGuard: 0.3,   // MHz clearance from a scanned signal edge
    edgeGuard: 0.1      // stay this far inside a device's band edges
  };

  const r3 = (x) => Math.round(x * 1000) / 1000;

  function products(freqs) {
    const p3 = [], p5 = [];
    for (let i = 0; i < freqs.length; i++) for (let j = 0; j < freqs.length; j++) {
      if (i === j) continue;
      p3.push(2 * freqs[i] - freqs[j]);
      p5.push(3 * freqs[i] - 2 * freqs[j]);
    }
    return { p3, p5 };
  }

  function candidates(ch, o) {
    if (ch.presets && ch.presets.length) return ch.presets.filter((f) => f >= ch.lo && f <= ch.hi);
    const step = ch.step || 0.025;
    const out = [];
    // Coarse-step units (e.g. 250 kHz) list their exact channels, edges included.
    const edge = step >= 0.1 ? 0 : o.edgeGuard;
    const first = Math.ceil(edge / step - 1e-9);
    for (let k = first; ch.lo + k * step <= ch.hi - edge + 1e-9; k++) out.push(r3(ch.lo + k * step));
    return out;
  }

  /* Why a frequency is unusable given what is already placed. Returns null
   * when it is fine. placed = [{f, iem}] */
  function conflict(f, iem, placed, env, o) {
    for (const t of env.tv || []) if (f > t.lo - o.tvGuard && f < t.hi + o.tvGuard) return 'TV channel ' + t.ch;
    for (const r of env.reserved || []) if (f >= r.lo && f < r.hi) return r.label;
    for (const s of env.signals || []) if (!s.tv && f > s.lo - o.signalGuard && f < s.hi + o.signalGuard) return 'scanned signal at ' + s.f.toFixed(3);
    for (const p of placed) {
      const need = iem || p.iem ? o.spacingIem : o.spacingMic;
      if (Math.abs(f - p.f) < need) return 'too close to ' + p.f.toFixed(3);
    }
    const old = placed.map((p) => p.f);
    if (old.length >= 2) {
      const { p3, p5 } = products(old);
      if (p3.some((x) => Math.abs(x - f) < o.imd3Guard)) return '3rd-order intermod of other channels';
      if (p5.some((x) => Math.abs(x - f) < o.imd5Guard)) return '5th-order intermod of other channels';
    }
    // Products that the new carrier would create, landing on existing ones.
    for (const a of old) {
      const n3 = [2 * f - a, 2 * a - f];
      const n5 = [3 * f - 2 * a, 3 * a - 2 * f];
      for (const b of old) {
        if (n3.some((x) => Math.abs(x - b) < o.imd3Guard)) return 'creates 3rd-order intermod on ' + b.toFixed(3);
        if (n5.some((x) => Math.abs(x - b) < o.imd5Guard)) return 'creates 5th-order intermod on ' + b.toFixed(3);
      }
    }
    return null;
  }

  // Distance to the nearest thing we would rather stay away from.
  function clearance(f, placed, env) {
    let d = Infinity;
    for (const p of placed) d = Math.min(d, Math.abs(f - p.f));
    for (const t of env.tv || []) d = Math.min(d, f < t.lo ? t.lo - f : f > t.hi ? f - t.hi : 0);
    for (const s of env.signals || []) if (!s.tv) d = Math.min(d, f < s.lo ? s.lo - f : f > s.hi ? f - s.hi : 0);
    const old = placed.map((p) => p.f);
    if (old.length >= 2) for (const x of products(old).p3) d = Math.min(d, Math.abs(f - x) * 1.5);
    return d;
  }

  /* channels: [{id, lo, hi, step?, presets?, iem?, locked?}]
   * env: {tv:[{ch,lo,hi}], signals:[{f,lo,hi,tv}], reserved:[{lo,hi,label}]}
   * Returns [{id, f|null, reason}] in the input order. */
  function coordinate(channels, env, opts) {
    const o = Object.assign({}, DEFAULTS, opts);
    env = env || {};
    const placed = [];
    const result = new Map();
    const locked = channels.filter((c) => Number.isFinite(c.locked));
    for (const c of locked) {
      placed.push({ f: c.locked, iem: !!c.iem });
      result.set(c.id, { id: c.id, f: c.locked, locked: true, reason: null });
    }
    // Hardest to place first: in-ears, then the narrowest bands.
    const todo = channels.filter((c) => !Number.isFinite(c.locked)).sort((a, b) =>
      (b.iem ? 1 : 0) - (a.iem ? 1 : 0) || (a.hi - a.lo) - (b.hi - b.lo));
    for (const c of todo) {
      let best = null, bestScore = -Infinity, firstReason = null;
      for (const f of candidates(c, o)) {
        const why = conflict(f, !!c.iem, placed, env, o);
        if (why) { if (!firstReason) firstReason = why; continue; }
        const score = clearance(f, placed, env) + (o.jitter ? o.jitter(f) : 0);
        if (score > bestScore) { bestScore = score; best = f; }
      }
      if (best === null) result.set(c.id, { id: c.id, f: null, reason: firstReason || 'no frequencies in this band' });
      else { placed.push({ f: best, iem: !!c.iem }); result.set(c.id, { id: c.id, f: best, reason: null }); }
    }
    return channels.map((c) => result.get(c.id));
  }

  /* Check frequencies the user has already set. Returns one entry per
   * channel with every problem found (empty list = clean). */
  function check(channels, env, opts) {
    const o = Object.assign({}, DEFAULTS, opts);
    env = env || {};
    return channels.map((c, i) => {
      const problems = [];
      if (!Number.isFinite(c.f)) return { id: c.id, problems: ['no frequency set'] };
      if (c.f < c.lo || c.f > c.hi) problems.push('outside this unit\'s band');
      const others = channels.filter((x, j) => j !== i && Number.isFinite(x.f)).map((x) => ({ f: x.f, iem: !!x.iem }));
      for (const t of env.tv || []) if (c.f > t.lo - o.tvGuard && c.f < t.hi + o.tvGuard) problems.push('on TV channel ' + t.ch);
      for (const r of env.reserved || []) if (c.f >= r.lo && c.f < r.hi) problems.push('in ' + r.label);
      for (const s of env.signals || []) if (!s.tv && c.f > s.lo - o.signalGuard && c.f < s.hi + o.signalGuard) problems.push('near scanned signal ' + s.f.toFixed(3));
      for (const p of others) {
        const need = c.iem || p.iem ? o.spacingIem : o.spacingMic;
        if (Math.abs(c.f - p.f) < need) problems.push('only ' + Math.round(Math.abs(c.f - p.f) * 1000) + ' kHz from ' + p.f.toFixed(3));
      }
      const of = others.map((p) => p.f);
      if (of.length >= 2) {
        const { p3, p5 } = products(of);
        if (p3.some((x) => Math.abs(x - c.f) < o.imd3Guard)) problems.push('hit by 3rd-order intermod');
        else if (p5.some((x) => Math.abs(x - c.f) < o.imd5Guard)) problems.push('hit by 5th-order intermod');
      }
      return { id: c.id, problems };
    });
  }

  return { coordinate, check, products, COORD_DEFAULTS: DEFAULTS };
});
