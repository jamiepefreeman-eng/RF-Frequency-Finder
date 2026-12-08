/* Demo mode: a made-up RF environment so the app can be tried before the
 * scanner arrives. Everything it shows is fake and labelled DEMO in the UI. */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.RFF = Object.assign(root.RFF || {}, m);
})(typeof self !== 'undefined' ? self : this, function () {
  function makeDemo(startMHz, endMHz, stepMHz) {
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const tv = [16, 19, 24, 27, 35].map((ch) => ({ lo: 470 + 6 * (ch - 14), hi: 476 + 6 * (ch - 14), lvl: -62 + (ch % 3) * 4 }));
    const carriers = [
      { f: 512.4, lvl: -70, duty: 1 },
      { f: 523.15, lvl: -80, duty: 0.7 },
      { f: 579.8, lvl: -74, duty: 0.3 },
      { f: 915.2, lvl: -72, duty: 0.6 },
      { f: 906.8, lvl: -84, duty: 0.4 }
    ];
    let t = 0;
    return function nextSweep() {
      t++;
      const n = Math.round((endMHz - startMHz) / stepMHz) + 1;
      const values = new Array(n);
      for (let i = 0; i < n; i++) {
        const f = startMHz + i * stepMHz;
        let v = -102 + rnd() * 5;
        for (const c of tv) if (f >= c.lo + 0.2 && f <= c.hi - 0.2) v = Math.max(v, c.lvl + rnd() * 3 + (Math.abs(f - (c.lo + 0.31)) < 0.1 ? 8 : 0));
        for (const c of carriers) {
          if (((t * 0.13 + c.f) % 1) > c.duty) continue;
          const d = (f - c.f) / 0.06;
          v = Math.max(v, c.lvl + rnd() * 2 - d * d * 4);
        }
        values[i] = Math.round(v * 10) / 10;
      }
      return { startMHz, stepMHz, values, time: Date.now(), demo: true };
    };
  }
  return { makeDemo };
});
