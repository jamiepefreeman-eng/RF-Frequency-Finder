/* Scan tab: runs the scanner (or demo), draws the plot and waterfall,
 * lists open windows and detected signals. */
(function () {
  const $ = (id) => document.getElementById(id);
  const PRESETS = { '470-616': [470, 616], '902-928': [902, 928] };

  const Scan = {
    running: false,
    demo: false,
    demoTimer: null,
    live: null,
    peak: null,
    sweeps: 0,
    analysis: null,
    lastListUpdate: 0,

    init() {
      const s = App.state.settings;
      this.plot = new Plots.SpectrumPlot($('plot'), (h) => this.showReadout(h));
      this.waterfall = new Plots.Waterfall($('waterfall'));
      this.plot.onViewChange = (v) => this.waterfall.setView(v);

      $('rangePreset').value = s.preset;
      $('startMHz').value = s.startMHz; $('endMHz').value = s.endMHz;
      $('binKHz').value = String(s.binKHz); $('gain').value = String(s.gain);
      $('threshold').value = s.aboveFloor; $('thVal').textContent = s.aboveFloor + ' dB';
      for (const [id, key] of [['layTv', 'tv'], ['layOpen', 'open'], ['layMine', 'mine'], ['layPeak', 'peak'], ['layImd', 'imd']]) {
        $(id).checked = !!s.layers[key];
        $(id).addEventListener('change', () => { s.layers[key] = $(id).checked; App.save(); this.redraw(); });
      }

      $('rangePreset').addEventListener('change', () => { s.preset = $('rangePreset').value; this.applyPreset(); });
      for (const id of ['startMHz', 'endMHz']) $(id).addEventListener('change', () => {
        s.preset = 'custom'; $('rangePreset').value = 'custom';
        s.startMHz = Number($('startMHz').value); s.endMHz = Number($('endMHz').value); this.rangeChanged();
      });
      $('binKHz').addEventListener('change', () => { s.binKHz = Number($('binKHz').value); this.rangeChanged(); });
      $('gain').addEventListener('change', () => { s.gain = $('gain').value; App.save(); if (this.running) this.restart(); });
      $('threshold').addEventListener('input', () => {
        s.aboveFloor = Number($('threshold').value); $('thVal').textContent = s.aboveFloor + ' dB'; App.save(); this.reanalyze();
      });
      $('clearPeak').addEventListener('click', () => { this.peak = this.live; this.reanalyze(); });
      $('saveScan').addEventListener('click', () => this.saveScan());
      $('loadScan').addEventListener('click', () => this.loadScan());
      $('exportWwb').addEventListener('click', () => this.exportWwb());

      window.rff.onSweep((sw) => this.onSweep(sw));
      window.rff.onError((m) => App.banner(m));
      window.rff.onStopped(() => { if (!this.demo) this.setRunning(false); });

      this.applyPreset(true);
      this.restoreLast();
    },

    range() { const s = App.state.settings; return { lo: Number(s.startMHz), hi: Number(s.endMHz) }; },
    key() { const r = this.range(); return r.lo + '-' + r.hi; },

    applyPreset(initial) {
      const s = App.state.settings;
      if (PRESETS[s.preset]) [s.startMHz, s.endMHz] = PRESETS[s.preset];
      if (s.preset === 'mygear') {
        const bands = Workbench.bands().filter((b) => b.hi < 700);
        const use = bands.length ? bands : Workbench.bands();
        if (use.length) { s.startMHz = Math.floor(Math.min(...use.map((b) => b.lo)) - 1); s.endMHz = Math.ceil(Math.max(...use.map((b) => b.hi)) + 1); }
        if (Workbench.bands().some((b) => b.hi > 700) && Workbench.bands().some((b) => b.hi < 700)) App.banner('Your gear uses both the 500 MHz and 900 MHz bands. Scan the UHF preset, then the 900 MHz preset: the Workbench uses both scans.');
      }
      $('startMHz').value = s.startMHz; $('endMHz').value = s.endMHz;
      if (!initial) this.rangeChanged();
    },

    rangeChanged() {
      const r = this.range();
      if (!(r.hi > r.lo + 1)) { App.banner('The end frequency must be above the start.'); return; }
      App.save();
      this.live = null; this.peak = null; this.sweeps = 0; this.waterfall.clear();
      this.restoreLast();
      if (this.running) this.restart();
      else this.redraw();
    },

    // Show the last saved scan for this range, so the app opens with data.
    restoreLast() {
      const saved = (App.state.scans || {})[this.key()];
      if (saved && saved.peak) {
        this.peak = saved.peak; this.live = saved.peak; this.demo = !!saved.demo;
        this.reanalyze();
        $('plotSub').textContent = 'Saved scan from ' + new Date(saved.time).toLocaleString() + (saved.demo ? ' (demo)' : '') + ' · press Start scan for live data';
      } else {
        this.analysis = null; this.redraw();
        $('plotSub').textContent = 'Live trace + peak hold · scroll to zoom, drag to pan, double-click to reset';
      }
    },

    async toggle() { if (this.running) this.stop(); else this.start(); },

    async start() {
      const st = await window.rff.status();
      const r = this.range(), s = App.state.settings;
      this.live = null; this.peak = null; this.sweeps = 0; this.waterfall.clear();
      $('plotSub').textContent = 'Live trace + peak hold · scroll to zoom, drag to pan, double-click to reset';
      if (st.rtlPower) {
        this.demo = false;
        const ok = await window.rff.startScan({ startMHz: r.lo, endMHz: r.hi, binKHz: s.binKHz, gain: s.gain, intervalSec: 1 });
        if (ok) { this.setRunning(true); App.banner(null); }
      } else {
        this.demo = true;
        const next = RFF.makeDemo(r.lo, r.hi, s.binKHz / 1000);
        this.demoTimer = setInterval(() => this.onSweep(next()), 700);
        this.setRunning(true);
        App.banner('No scanner software found, so this is DEMO data. Once your SDR arrives, follow "Scanner setup" in the README, then press Start scan again.');
      }
    },

    stop() {
      if (this.demoTimer) { clearInterval(this.demoTimer); this.demoTimer = null; }
      window.rff.stopScan();
      this.setRunning(false);
    },

    restart() { this.stop(); setTimeout(() => this.start(), 300); },

    setRunning(on) {
      this.running = on;
      $('scanBtn').textContent = on ? 'Stop scan' : 'Start scan';
      App.updateStatus();
    },

    onSweep(sw) {
      const r = this.range();
      if (Math.abs(sw.startMHz - r.lo) > 0.001) return; // stale sweep from the previous range
      this.live = sw;
      this.peak = RFF.peakHold(this.peak, sw);
      this.sweeps++;
      this.reanalyze(true);
      this.waterfall.setScale(this.analysis.floor);
      this.waterfall.push(sw);
      App.state.scans = App.state.scans || {};
      App.state.scans[this.key()] = { peak: this.peak, time: Date.now(), demo: !!sw.demo };
      App.save();
      $('demoBadge').hidden = !this.demo;
    },

    reanalyze(fromSweep) {
      if (!this.peak) { this.redraw(); return; }
      const s = App.state.settings;
      this.analysis = RFF.analyze(this.peak, { aboveFloor: s.aboveFloor, manualTv: App.state.manualTv });
      this.plot.setRange(this.range().lo, this.range().hi);
      this.redraw();
      const now = Date.now();
      if (!fromSweep || now - this.lastListUpdate > 1000) { this.lastListUpdate = now; this.renderLists(); App.scanUpdated(); }
    },

    redraw() {
      const s = App.state.settings;
      if (!this.live || !this.analysis) { this.plot.setData(null); return; }
      const mine = Workbench.carriers();
      this.plot.setData({ live: this.live, peak: this.peak, analysis: this.analysis, layers: s.layers, mine, imd: Workbench.imdProducts() });
    },

    renderLists() {
      const a = this.analysis;
      $('sumFloor').textContent = a.floor.toFixed(1) + ' dB';
      $('sumTv').textContent = a.tv.length;
      $('sumSig').textContent = a.signals.filter((x) => !x.tv).length;
      $('sumOpen').textContent = a.windows.length;
      $('sumSweeps').textContent = this.sweeps;

      const ol = $('openList'); ol.textContent = '';
      if (!a.windows.length) ol.append(el('p', 'muted small', 'No open windows at this threshold.'));
      for (const w of a.windows.slice(0, 8)) {
        const row = el('div', 'item');
        const g = el('div', 'grow');
        g.append(el('div', 't mono', w.lo.toFixed(3) + ' – ' + w.hi.toFixed(3)), el('div', 's', w.width.toFixed(2) + ' MHz clear · centre ' + w.best.toFixed(3)));
        const b = el('button', 'btn small', 'Zoom');
        b.addEventListener('click', () => { this.plot.view = { lo: Math.max(this.range().lo, w.lo - 2), hi: Math.min(this.range().hi, w.hi + 2) }; this.plot.onViewChange(this.plot.view); this.plot.draw(); });
        row.append(g, b); ol.append(row);
      }

      const tb = $('sigTable').querySelector('tbody'); tb.textContent = '';
      const mine = Workbench.carriers();
      const rows = a.signals.slice().sort((x, y) => x.f - y.f);
      for (const sg of rows) {
        const own = mine.find((m) => Math.abs(m.f - sg.f) < 0.1);
        const tr = document.createElement('tr');
        const what = own ? own.label : sg.type;
        const cls = own ? 'pill mine' : sg.tv ? 'pill tv' : 'pill';
        const freq = sg.tv ? sg.lo.toFixed(0) + '–' + sg.hi.toFixed(0) : sg.f.toFixed(3);
        tr.append(el('td', 'mono', freq), el('td', 'mono muted', '+' + sg.aboveFloor.toFixed(0)));
        const td = document.createElement('td'); td.append(el('span', cls, what)); tr.append(td);
        tb.append(tr);
      }
      if (!rows.length) { const tr = document.createElement('tr'); tr.append(el('td', 'muted', 'Nothing above the threshold.')); tb.append(tr); }
    },

    showReadout(h) {
      $('readout').textContent = h ? h.f.toFixed(3) + ' MHz   live ' + (isFinite(h.v) ? h.v.toFixed(1) : '—') + ' dB   peak ' + (isFinite(h.pk) ? h.pk.toFixed(1) : '—') + ' dB' : '';
    },

    exportWwb() {
      if (!this.peak) return App.banner('Run or open a scan first.');
      const lines = this.peak.values.map((v, i) => (this.peak.startMHz + i * this.peak.stepMHz).toFixed(3) + ',' + v.toFixed(1));
      window.rff.saveFile('scan-' + this.key() + '.csv', lines.join('\r\n') + '\r\n', [{ name: 'CSV', extensions: ['csv'] }]);
    },

    saveScan() {
      if (!this.peak) return App.banner('Run or open a scan first.');
      const data = { app: 'RF Frequency Finder', version: 1, saved: new Date().toISOString(), demo: this.demo, sweep: this.peak };
      window.rff.saveFile('rf-scan-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data), [{ name: 'RF Frequency Finder scan', extensions: ['json'] }]);
    },

    async loadScan() {
      let f;
      try { f = await window.rff.openFile(); } catch (e) { return App.banner('Could not open that file: ' + e.message); }
      if (!f) return;
      let sweep = null, demo = false;
      try {
        if (/\.json$/i.test(f.name)) {
          const d = JSON.parse(f.content);
          sweep = d.sweep; demo = !!d.demo;
          if (!sweep || !Array.isArray(sweep.values)) throw new Error('not a scan file');
        } else {
          // CSV/TXT of "MHz, level" pairs (WWB and RF Explorer style).
          const pts = [];
          for (const line of f.content.split(/\r?\n/)) {
            const m = line.split(/[,;\t ]+/).map(Number);
            if (m.length >= 2 && isFinite(m[0]) && isFinite(m[1])) pts.push([m[0] > 1e5 ? m[0] / 1e6 : m[0], m[1]]);
          }
          if (pts.length < 10) throw new Error('no frequency/level pairs found');
          pts.sort((a, b) => a[0] - b[0]);
          const lo = pts[0][0], hi = pts[pts.length - 1][0];
          const step = Math.max(0.025, (hi - lo) / 6000);
          const n = Math.round((hi - lo) / step) + 1;
          sweep = { startMHz: lo, stepMHz: step, values: new Array(n).fill(NaN) };
          for (const [fm, v] of pts) { const k = Math.round((fm - lo) / step); if (!(sweep.values[k] >= v)) sweep.values[k] = v; }
          let last = pts[0][1];
          sweep.values = sweep.values.map((v) => (isFinite(v) ? (last = v) : last));
        }
      } catch (e) { return App.banner('Could not read that scan: ' + e.message); }
      if (this.running) this.stop();
      const s = App.state.settings;
      s.preset = 'custom'; $('rangePreset').value = 'custom';
      s.startMHz = Math.round(sweep.startMHz * 1000) / 1000;
      s.endMHz = Math.round((sweep.startMHz + (sweep.values.length - 1) * sweep.stepMHz) * 1000) / 1000;
      $('startMHz').value = s.startMHz; $('endMHz').value = s.endMHz;
      App.state.scans = App.state.scans || {};
      App.state.scans[this.key()] = { peak: sweep, time: Date.now(), demo };
      App.save();
      this.live = null; this.peak = null; this.waterfall.clear();
      this.restoreLast();
      App.banner('Opened ' + f.name + '.');
    }
  };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  window.el = el;
  window.Scan = Scan;
})();
