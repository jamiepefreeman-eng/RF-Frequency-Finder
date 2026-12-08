/* Mic Frequency Workbench: inventory, frequency assignment and RF checks. */
(function () {
  const $ = (id) => document.getElementById(id);
  const CUSTOM = '__custom__';

  const Workbench = {
    qty: 1,
    status: {},   // channelId -> {problems:[], note}

    lib() { return RFF.LIBRARY.concat(App.state.customDevices || []); },
    device(id) { return this.lib().find((d) => d.id === id) || null; },

    init() {
      $('wbBrand').addEventListener('change', () => this.fillModels());
      $('wbModel').addEventListener('change', () => this.fillBands());
      $('wbBand').addEventListener('change', () => this.showCustom());
      $('qtyUp').addEventListener('click', () => { this.qty = Math.min(24, this.qty + 1); $('qty').textContent = this.qty; });
      $('qtyDown').addEventListener('click', () => { this.qty = Math.max(1, this.qty - 1); $('qty').textContent = this.qty; });
      $('wbAdd').addEventListener('click', () => this.add());
      $('wbCalc').addEventListener('click', () => this.calculate());
      $('wbCheck').addEventListener('click', () => { this.runCheck(); this.render(); });
      $('wbExport').addEventListener('click', () => this.exportCsv());
      $('wbPrint').addEventListener('click', () => this.print());
      new ResizeObserver(() => this.drawPlan()).observe($('planPlot'));
      this.fillBrands();
      this.render();
    },

    // ------------------------------------------------------------ add form
    fillBrands() {
      const sel = $('wbBrand'); const cur = sel.value; sel.textContent = '';
      for (const b of RFF.brands(this.lib())) sel.append(new Option(b, b));
      if (cur) sel.value = cur;
      this.fillModels();
    },
    fillModels() {
      const sel = $('wbModel'); sel.textContent = '';
      for (const d of RFF.modelsFor(this.lib(), $('wbBrand').value)) sel.append(new Option(d.model + (d.kind === 'iem' ? ' (in-ear)' : ''), d.id));
      this.fillBands();
    },
    fillBands() {
      const d = this.device($('wbModel').value); const sel = $('wbBand'); sel.textContent = '';
      if (!d) return;
      for (const b of d.bands) sel.append(new Option(b.code + ' · ' + b.lo + '–' + b.hi + ' MHz', b.code));
      sel.append(new Option('Enter range from label…', CUSTOM));
      const parts = [d.desc];
      if (d.verified) parts.push('✓ range checked against maker specs');
      else if (!d.bands.length) parts.push('Enter the MHz range printed on your unit.');
      if (d.tuning === 'group-channel') parts.push('Tunes by Group/Channel: load its channel list in Device Library for exact picks.');
      $('wbNote').textContent = parts.join(' · ');
      this.showCustom();
    },
    showCustom() { $('wbCustom').hidden = $('wbBand').value !== CUSTOM; },

    add() {
      const d = this.device($('wbModel').value); if (!d) return;
      const item = { id: 'i' + Date.now().toString(36), deviceId: d.id, qty: this.qty };
      if ($('wbBand').value === CUSTOM) {
        const lo = Number($('wbLo').value), hi = Number($('wbHi').value);
        if (!(lo > 25 && hi > lo + 0.1)) return App.banner('Enter the band range from the label, e.g. 542 to 572.');
        item.bandCode = 'Custom'; item.lo = lo; item.hi = hi;
      } else item.bandCode = $('wbBand').value;
      App.state.inventory.push(item);
      this.qty = 1; $('qty').textContent = '1';
      App.save(); this.calculate();
    },

    remove(id) {
      App.state.inventory = App.state.inventory.filter((x) => x.id !== id);
      for (const k of Object.keys(App.state.channels)) if (k.startsWith(id + '-')) delete App.state.channels[k];
      App.save(); this.runCheck(); this.render(); Scan.redraw();
    },

    // ------------------------------------------------------------ model
    bandOf(item) {
      const d = this.device(item.deviceId);
      if (item.bandCode === 'Custom') return { code: 'Custom', lo: item.lo, hi: item.hi, step: d ? d.step : 0.025 };
      const b = d && d.bands.find((x) => x.code === item.bandCode);
      return b ? { code: b.code, lo: b.lo, hi: b.hi, step: b.step || d.step || 0.025 } : null;
    },

    channels() {
      const out = [];
      const count = { mic: 0, iem: 0 };
      for (const it of App.state.inventory) {
        const d = this.device(it.deviceId), band = this.bandOf(it);
        if (!d || !band) continue;
        for (let n = 1; n <= it.qty; n++) {
          const id = it.id + '-' + n;
          count[d.kind]++;
          const st = App.state.channels[id] || (App.state.channels[id] = {});
          if (!st.name) st.name = (d.kind === 'iem' ? 'IEM mix ' : 'Mic ') + count[d.kind];
          const list = (App.state.channelLists || {})[d.id + '|' + band.code];
          out.push({ id, item: it, device: d, band, iem: d.kind === 'iem', st, presets: list && list.length ? list : null });
        }
      }
      return out;
    },

    bands() {
      return App.state.inventory.map((it) => { const d = this.device(it.deviceId), b = this.bandOf(it); return d && b ? { lo: b.lo, hi: b.hi, label: d.brand + ' ' + d.model + ' ' + b.code } : null; }).filter(Boolean);
    },

    carriers() {
      return this.channels().filter((c) => Number.isFinite(c.st.f)).map((c) => ({ f: c.st.f, label: c.st.name }));
    },

    imdProducts() {
      const fs = this.carriers().map((c) => c.f);
      return fs.length >= 2 ? RFF.products(fs).p3 : [];
    },

    // Everything the scans know, across every scanned range.
    env() {
      const s = App.state.settings, tv = [], signals = [];
      for (const scan of Object.values(App.state.scans || {})) {
        if (!scan || !scan.peak) continue;
        const a = RFF.analyze(scan.peak, { aboveFloor: s.aboveFloor, manualTv: [] });
        for (const t of a.tv) if (!tv.some((x) => x.ch === t.ch)) tv.push(t);
        signals.push(...a.signals.filter((x) => !x.tv));
      }
      for (const ch of App.state.manualTv) if (!tv.some((x) => x.ch === ch)) { const r = RFF.channelRange(ch); tv.push({ ch, lo: r.lo, hi: r.hi, source: 'manual' }); }
      // Our own carriers show up in scans: never treat them as interference.
      const own = this.carriers().map((c) => c.f);
      return { tv, signals: signals.filter((x) => !own.some((f) => Math.abs(f - x.f) < 0.1)), reserved: RFF.RESERVED };
    },

    scanCoverage() {
      const scans = Object.values(App.state.scans || {}).filter((x) => x && x.peak);
      const covered = (b) => scans.some((x) => x.peak.startMHz <= b.lo && x.peak.startMHz + (x.peak.values.length - 1) * x.peak.stepMHz >= b.hi);
      return { scans, missing: this.bands().filter((b) => !covered(b)) };
    },

    // ------------------------------------------------------------ actions
    calculate() {
      const chans = this.channels();
      const input = chans.map((c) => ({ id: c.id, lo: c.band.lo, hi: c.band.hi, step: c.band.step, presets: c.presets, iem: c.iem, locked: c.st.locked && Number.isFinite(c.st.f) ? c.st.f : undefined }));
      let seed = Date.now() % 997;
      const jitter = () => { seed = (seed * 9301 + 49297) % 233280; return (seed / 233280) * 0.02; };
      const res = RFF.coordinate(input, this.env(), { jitter });
      this.status = {};
      for (const r of res) {
        const c = chans.find((x) => x.id === r.id);
        if (r.f === null) { c.st.f = undefined; this.status[r.id] = { problems: ['No safe frequency: ' + r.reason] }; }
        else c.st.f = r.f;
      }
      App.save();
      this.runCheck(true);
      this.render();
      Scan.redraw();
    },

    runCheck(keepNoRoom) {
      const chans = this.channels();
      const res = RFF.check(chans.map((c) => ({ id: c.id, f: c.st.f, lo: c.band.lo, hi: c.band.hi, iem: c.iem })), this.env());
      for (const r of res) {
        if (keepNoRoom && this.status[r.id] && /^No safe/.test(this.status[r.id].problems[0] || '')) continue;
        this.status[r.id] = { problems: r.problems };
      }
    },

    // ------------------------------------------------------------ views
    render() {
      const chans = this.channels();
      // Inventory
      const inv = $('invList'); inv.textContent = '';
      if (!App.state.inventory.length) inv.append(el('p', 'muted small', 'Nothing yet.'));
      for (const it of App.state.inventory) {
        const d = this.device(it.deviceId), b = this.bandOf(it); if (!d || !b) continue;
        const row = el('div', 'item');
        row.append(el('span', 'kind' + (d.kind === 'iem' ? ' iem' : ''), d.kind === 'iem' ? 'IEM' : 'MIC'));
        const g = el('div', 'grow'); g.append(el('div', 't', d.brand + ' ' + d.model), el('div', 's mono', b.code + ' · ' + b.lo + '–' + b.hi + ' MHz'));
        const x = el('button', 'x', '✕'); x.setAttribute('aria-label', 'Remove ' + d.model); x.addEventListener('click', () => this.remove(it.id));
        row.append(g, el('span', 'mono', '×' + it.qty), x);
        inv.append(row);
      }
      // Table
      const tb = $('wbTable').querySelector('tbody'); tb.textContent = '';
      $('wbEmpty').hidden = chans.length > 0;
      for (const c of chans) {
        const tr = document.createElement('tr');
        const name = document.createElement('input'); name.type = 'text'; name.value = c.st.name; name.className = 'name'; name.setAttribute('aria-label', 'Channel name');
        name.addEventListener('change', () => { c.st.name = name.value; App.save(); this.drawPlan(); Scan.redraw(); });
        const fr = document.createElement('input'); fr.type = 'number'; fr.step = String(c.band.step || 0.025); fr.className = 'freq mono'; fr.setAttribute('aria-label', 'Frequency in MHz');
        fr.value = Number.isFinite(c.st.f) ? c.st.f.toFixed(3) : '';
        fr.addEventListener('change', () => { const v = Number(fr.value); c.st.f = fr.value && isFinite(v) ? Math.round(v * 1000) / 1000 : undefined; App.save(); this.runCheck(); this.render(); Scan.redraw(); });
        const lk = document.createElement('input'); lk.type = 'checkbox'; lk.checked = !!c.st.locked; lk.setAttribute('aria-label', 'Lock this frequency');
        lk.addEventListener('change', () => { c.st.locked = lk.checked; App.save(); });
        const st = this.status[c.id];
        const pill = !Number.isFinite(c.st.f) && !(st && st.problems.length) ? el('span', 'pill', 'Not set')
          : st && st.problems.length ? el('span', 'pill bad', st.problems[0]) : el('span', 'pill ok', 'Clear');
        if (st && st.problems.length > 1) pill.title = st.problems.join('\n');
        const how = c.presets ? 'From your channel list. ' + (c.device.howTo || '') : (c.device.howTo || 'Enter this frequency on the unit, then sync.');
        const eq = el('td', 'eq'); eq.append(el('div', 't', c.device.brand + ' ' + c.device.model), el('div', 'small muted mono', c.band.code + ' · ' + c.band.lo + '–' + c.band.hi));
        tr.append(td(name), eq, td(fr), td(lk), el('td', 'how', how), td(pill));
        tb.append(tr);
      }
      this.renderSummary(chans);
      this.drawPlan();
    },

    renderSummary(chans) {
      const set = chans.filter((c) => Number.isFinite(c.st.f));
      const bad = chans.filter((c) => (this.status[c.id] || { problems: [] }).problems.length);
      const v = $('verdict');
      if (!chans.length) { v.textContent = '—'; v.className = 'verdict'; $('verdictSub').textContent = 'Add equipment to check it.'; }
      else if (bad.length) { v.textContent = bad.length + ' need' + (bad.length === 1 ? 's' : '') + ' attention'; v.className = 'verdict bad'; $('verdictSub').textContent = 'Recalculate, lock what you can\'t change, or try a different band.'; }
      else if (set.length < chans.length) { v.textContent = (chans.length - set.length) + ' not set'; v.className = 'verdict'; $('verdictSub').textContent = 'Press Find safe frequencies.'; }
      else { v.textContent = 'All ' + chans.length + ' clear'; v.className = 'verdict ok'; $('verdictSub').textContent = 'Safe to set. Rescan at the venue before the show.'; }

      const has = (re) => bad.some((c) => this.status[c.id].problems.some((p) => re.test(p)));
      const fs = set.map((c) => c.st.f).sort((a, b) => a - b);
      let minSp = Infinity; for (let i = 1; i < fs.length; i++) minSp = Math.min(minSp, fs[i] - fs[i - 1]);
      const cov = this.scanCoverage();
      const env = this.env();
      const list = [
        [!has(/TV|astronomy|mobile/), 'Clear of TV stations', env.tv.length + ' TV channel' + (env.tv.length === 1 ? '' : 's') + ' known (scan + marked)'],
        [!has(/scanned signal/), 'Clear of scanned signals', env.signals.length + ' other signal' + (env.signals.length === 1 ? '' : 's') + ' avoided'],
        [!has(/kHz from|too close/), 'Spacing between your units', fs.length > 1 ? 'Tightest pair ' + Math.round(minSp * 1000) + ' kHz apart' : 'Only one unit set'],
        [!has(/intermod/), 'No intermod hits', fs.length > 1 ? RFF.products(fs).p3.length + ' 3rd-order products checked' : 'Needs two or more units'],
        [!cov.missing.length && cov.scans.length > 0, 'Scan covers your bands', cov.scans.length ? (cov.missing.length ? 'Not scanned: ' + cov.missing.map((b) => b.label).join(', ') : 'Every band has scan data') : 'No scan yet: planning from TV list only']
      ];
      const box = $('checks'); box.textContent = '';
      for (const [ok, t, dtl] of list) {
        const row = el('div', 'chk'); const i = el('i', ok ? '' : 'bad', ok ? '✓' : '!');
        const s = el('div'); s.append(el('div', 't', t), el('div', 'd', dtl));
        row.append(i, s); box.append(row);
      }
      const scans = cov.scans;
      $('wbScanInfo').textContent = scans.length ? scans.map((x) => (x.peak.startMHz.toFixed(0) + '–' + (x.peak.startMHz + (x.peak.values.length - 1) * x.peak.stepMHz).toFixed(0) + ' MHz, ' + new Date(x.time).toLocaleString() + (x.demo ? ' (DEMO)' : ''))).join(' · ') : 'No scan yet. Results use only the TV channels you marked.';
    },

    drawPlan() {
      const env = this.env();
      Plots.drawPlan($('planPlot'), { bands: this.bands(), tv: env.tv, signals: env.signals, imd: this.imdProducts(), carriers: this.carriers() });
    },

    exportCsv() {
      const rows = [['Channel', 'Brand', 'Model', 'Band', 'Frequency (MHz)', 'Status']];
      for (const c of this.channels()) {
        const st = this.status[c.id];
        rows.push([c.st.name, c.device.brand, c.device.model, c.band.code, Number.isFinite(c.st.f) ? c.st.f.toFixed(3) : '', st && st.problems.length ? st.problems.join('; ') : (Number.isFinite(c.st.f) ? 'Clear' : 'Not set')]);
      }
      const csv = rows.map((r) => r.map((x) => '"' + String(x).replace(/"/g, '""') + '"').join(',')).join('\r\n');
      window.rff.saveFile('frequency-plan.csv', csv + '\r\n', [{ name: 'CSV', extensions: ['csv'] }]);
    },

    print() {
      const sheet = $('printSheet'); sheet.textContent = '';
      sheet.append(el('h1', '', 'RF Frequency Finder · setup sheet'), el('p', '', new Date().toLocaleString()));
      const t = document.createElement('table');
      const head = document.createElement('tr'); for (const h of ['Channel', 'Equipment', 'Band', 'Set to (MHz)', 'Status']) head.append(el('th', '', h));
      t.append(head);
      for (const c of this.channels()) {
        const st = this.status[c.id], tr = document.createElement('tr');
        for (const v of [c.st.name, c.device.brand + ' ' + c.device.model, c.band.code, Number.isFinite(c.st.f) ? c.st.f.toFixed(3) : '—', st && st.problems.length ? st.problems.join('; ') : 'Clear']) tr.append(el('td', '', v));
        t.append(tr);
      }
      sheet.append(t);
      window.print();
    }
  };

  function td(child) { const t = document.createElement('td'); t.append(child); return t; }
  window.Workbench = Workbench;
})();
