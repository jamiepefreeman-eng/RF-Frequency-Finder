const test = require('node:test');
const assert = require('node:assert');
const { parseLine, SweepAssembler } = require('../src/shared/rtlpower');
const { analyze, noiseFloor, likelySpur } = require('../src/shared/analysis');
const { coordinate, check, products } = require('../src/shared/coordination');
const { makeDemo } = require('../src/shared/demo');
const { channelRange, channelAt } = require('../src/shared/tv');
const { LIBRARY } = require('../src/shared/devices');

test('TV channel table', () => {
  assert.deepStrictEqual(channelRange(14), { ch: 14, lo: 470, hi: 476 });
  assert.deepStrictEqual(channelRange(36), { ch: 36, lo: 602, hi: 608 });
  assert.strictEqual(channelAt(557.3), 28);
});

test('parses an rtl_power line', () => {
  const h = parseLine('2026-12-08, 10:20:01, 470000000, 472400000, 25000.00, 4096, -45.2, -44.9, -50');
  assert.strictEqual(h.hzLow, 470000000);
  assert.strictEqual(h.hzStep, 25000);
  assert.deepStrictEqual(h.values, [-45.2, -44.9, -50]);
  assert.strictEqual(parseLine('garbage'), null);
});

test('assembles hops into sweeps and keeps peaks', () => {
  const sweeps = [];
  const asm = new SweepAssembler(470, 470.2, 0.025, (s) => sweeps.push(s));
  asm.write('2026-12-08, 10:00:00, 470000000, 470100000, 25000, 10, -90, -90, -40, -90\n');
  asm.write('2026-12-08, 10:00:00, 470100000, 470200000, 25000, 10, -91, -91, -91, -91, -91\n');
  asm.write('2026-12-08, 10:00:01, 470000000, 470100000, 25000, 10, -92, -92');
  assert.strictEqual(sweeps.length, 0);
  asm.write(', -92, -92\n');
  assert.strictEqual(sweeps.length, 1, 'new timestamp closes the first sweep');
  assert.strictEqual(sweeps[0].values.length, 9);
  assert.strictEqual(sweeps[0].values[2], -40);
  asm.flush();
  assert.strictEqual(sweeps.length, 2);
});

test('analysis finds TV, carriers and open windows in demo data', () => {
  const next = makeDemo(470, 616, 0.025);
  let peak = null;
  for (let i = 0; i < 20; i++) { const s = next(); peak = peak ? { ...s, values: peak.values.map((v, k) => Math.max(v, s.values[k])) } : s; }
  const a = analyze(peak, { aboveFloor: 10 });
  assert.ok(noiseFloor(peak) < -90);
  assert.deepStrictEqual(a.tv.map((t) => t.ch), [16, 19, 24, 27, 35]);
  const carriers = a.signals.filter((s) => !s.tv).map((s) => s.f);
  for (const f of [512.4, 523.15, 579.8]) assert.ok(carriers.some((c) => Math.abs(c - f) < 0.05), 'found ' + f);
  assert.ok(a.windows.length > 0);
  for (const w of a.windows) for (const t of a.tv) assert.ok(w.hi <= t.lo || w.lo >= t.hi, 'window overlaps TV ch ' + t.ch);
});

test('coordination keeps spacing, avoids TV/signals and intermod', () => {
  const env = {
    tv: [{ ch: 27, lo: 548, hi: 554 }, { ch: 31, lo: 572, hi: 578 }],
    signals: [{ f: 560, lo: 559.95, hi: 560.05, tv: false }]
  };
  const chans = [];
  for (let i = 0; i < 6; i++) chans.push({ id: 'm' + i, lo: 542, hi: 572, step: 0.025 });
  chans.push({ id: 'iem', lo: 555, hi: 575, step: 0.025, iem: true });
  const res = coordinate(chans, env);
  const fs = res.map((r) => r.f);
  assert.ok(fs.every((f) => f !== null), 'all placed');
  const verdict = check(chans.map((c, i) => ({ ...c, f: fs[i] })), env);
  assert.deepStrictEqual(verdict.map((v) => v.problems), chans.map(() => []));
  for (const f of fs) {
    assert.ok(!(f > 547.75 && f < 554.25), f + ' on TV 27');
    assert.ok(Math.abs(f - 560) > 0.3, f + ' near scanned signal');
  }
  const { p3 } = products(fs);
  for (const f of fs) assert.ok(p3.every((p) => Math.abs(p - f) >= 0.1), 'IMD hit on ' + f);
});

test('locked channels stay put and presets are respected', () => {
  const chans = [
    { id: 'a', lo: 542, hi: 572, locked: 557.3 },
    { id: 'b', lo: 542, hi: 572, presets: [542.15, 557.4, 563.85, 569.0] }
  ];
  const res = coordinate(chans, {});
  assert.strictEqual(res[0].f, 557.3);
  assert.ok([542.15, 563.85, 569.0].includes(res[1].f), 'picked a preset away from the lock, got ' + res[1].f);
});

test('check flags a clash the user typed in', () => {
  const r = check([{ id: 'a', f: 550.0, lo: 542, hi: 572 }, { id: 'b', f: 550.2, lo: 542, hi: 572 }], { tv: [{ ch: 28, lo: 554, hi: 560 }] });
  assert.ok(r[0].problems.some((p) => /kHz from/.test(p)));
});

test('reports when a band is full', () => {
  const chans = [];
  for (let i = 0; i < 40; i++) chans.push({ id: 'x' + i, lo: 530.05, hi: 542.3, step: 0.25 });
  const res = coordinate(chans, {});
  assert.ok(res.some((r) => r.f === null && r.reason));
});

test('device library is well formed', () => {
  const ids = new Set();
  for (const d of LIBRARY) {
    assert.ok(!ids.has(d.id), 'duplicate id ' + d.id); ids.add(d.id);
    assert.ok(['mic', 'iem'].includes(d.kind));
    for (const b of d.bands) assert.ok(b.hi > b.lo && b.lo >= 470, d.id + ' ' + b.code);
  }
});

test('sloped, bulging noise floor (real dongle) is not mistaken for TV', () => {
  let seed = 99; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const step = 0.025, n = Math.round(146 / step) + 1, values = [];
  for (let i = 0; i < n; i++) {
    const f = 470 + i * step;
    let floor = -10 - (f - 470) * 0.12;                     // slopes 18 dB across the band
    if (f < 500) floor += 6 * Math.sin((f - 470) / 30 * Math.PI); // bulge at the low end
    let v = floor + (rnd() - 0.5) * 5;
    if (f >= 566.2 && f <= 571.8) v = floor + 15 + (rnd() - 0.5) * 3;  // real TV on ch 30
    for (const [cf, lift] of [[549.1, 40], [590.3, 16]]) { const d = (f - cf) / 0.05; v = Math.max(v, floor + lift - d * d * 4); }
    values.push(Math.round(v * 10) / 10);
  }
  const a = analyze({ startMHz: 470, stepMHz: step, values }, { aboveFloor: 10 });
  assert.deepStrictEqual(a.tv.map((t) => t.ch), [30]);
  const other = a.signals.filter((s) => !s.tv);
  assert.ok(other.some((s) => Math.abs(s.f - 549.1) < 0.05), 'mic at 549.1 found');
  assert.ok(other.some((s) => Math.abs(s.f - 590.3) < 0.05), 'carrier at 590.3 found');
  assert.ok(other.length <= 4, 'noise not counted as signals, got ' + other.map((s) => s.f).join(', '));
  assert.ok(a.windows.some((w) => w.lo < 480 && w.hi > 495), 'bulge region counts as open');
});

test('dongle spurs are labelled', () => {
  assert.ok(likelySpur(547.2) && likelySpur(576.0) && !likelySpur(549.1));
});
