/* TV Stations tab and Device Library tab. */
(function () {
  const $ = (id) => document.getElementById(id);

  const TvTab = {
    render() {
      const grid = $('tvGrid'); grid.textContent = '';
      const env = Workbench.env();
      for (const c of RFF.uhfChannels()) {
        const scanned = env.tv.some((t) => t.ch === c.ch && t.source !== 'manual');
        const manual = App.state.manualTv.includes(c.ch);
        const cell = el('label', 'tv-cell' + (scanned || manual ? ' on' : ''));
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = manual;
        cb.addEventListener('change', () => {
          const set = new Set(App.state.manualTv);
          if (cb.checked) set.add(c.ch); else set.delete(c.ch);
          App.state.manualTv = Array.from(set).sort((a, b) => a - b);
          App.save(); this.render(); Scan.reanalyze(); Workbench.runCheck(); Workbench.render();
        });
        const g = el('div', 'grow');
        g.append(el('div', 't', 'Channel ' + c.ch), el('div', 'small muted mono', c.lo + '–' + c.hi + ' MHz'));
        cell.append(cb, g);
        if (scanned) cell.append(el('span', 'pill tv', 'Found in scan'));
        else if (manual) cell.append(el('span', 'pill tv', 'Marked on air'));
        grid.append(cell);
      }
    }
  };

  const LibTab = {
    init() {
      $('cuAdd').addEventListener('click', () => this.addCustom());
      $('clDevice').addEventListener('change', () => this.loadList());
      $('clSave').addEventListener('click', () => this.saveList());
      $('clClear').addEventListener('click', () => {
        delete App.state.channelLists[$('clDevice').value]; App.save(); this.loadList(); Workbench.render();
      });
    },

    render() {
      const box = $('libList'); box.textContent = '';
      const lib = Workbench.lib();
      for (const brand of RFF.brands(lib)) {
        box.append(el('div', 'lib-brand', brand));
        for (const d of RFF.modelsFor(lib, brand)) {
          const row = el('div', 'lib-row');
          const n = el('div'); n.append(el('div', 't', d.model + (d.kind === 'iem' ? ' · in-ear' : '')), el('div', 'small muted', d.desc || ''));
          const bands = d.bands.length ? d.bands.map((b) => b.code + ': ' + b.lo + '–' + b.hi).join('   ') : 'Range from label';
          const right = el('div', 'small');
          if (d.custom) {
            const x = el('button', 'btn small', 'Delete');
            x.addEventListener('click', () => { App.state.customDevices = App.state.customDevices.filter((c) => c.id !== d.id); App.save(); this.render(); Workbench.fillBrands(); });
            right.append(x);
          } else if (d.verified) right.append(el('span', 'ver', '✓ checked'));
          row.append(n, el('div', 'bands', bands), right);
          box.append(row);
        }
      }
      // Channel-list picker: every device band.
      const sel = $('clDevice'), cur = sel.value; sel.textContent = '';
      for (const d of lib) for (const b of d.bands) {
        const key = d.id + '|' + b.code;
        const has = (App.state.channelLists[key] || []).length;
        sel.append(new Option(d.brand + ' ' + d.model + ' · ' + b.code + (has ? '  (' + has + ' saved)' : ''), key));
      }
      if (cur) sel.value = cur;
      if (!sel.value) { const blx = Array.from(sel.options).find((o) => o.value.startsWith('shure-blx|')); if (blx) sel.value = blx.value; }
      this.loadList();
    },

    loadList() {
      const list = App.state.channelLists[$('clDevice').value] || [];
      $('clText').value = list.map((f) => f.toFixed(3)).join('\n');
      $('clInfo').textContent = list.length ? list.length + ' frequencies saved for this band.' : 'No list saved: the Workbench uses the full band in fine steps.';
    },

    saveList() {
      const key = $('clDevice').value;
      const [id, code] = key.split('|');
      const d = Workbench.device(id), b = d && d.bands.find((x) => x.code === code);
      const nums = ($('clText').value.match(/\d{2,4}(\.\d+)?/g) || []).map(Number).filter((f) => b && f >= b.lo - 0.001 && f <= b.hi + 0.001);
      const uniq = Array.from(new Set(nums.map((f) => Math.round(f * 1000) / 1000))).sort((x, y) => x - y);
      if (!uniq.length) return App.banner('No frequencies inside ' + (b ? b.lo + '–' + b.hi + ' MHz' : 'this band') + ' were found in the text.');
      App.state.channelLists[key] = uniq;
      App.save(); this.render(); Workbench.render();
      App.banner('Saved ' + uniq.length + ' frequencies for ' + d.brand + ' ' + d.model + ' ' + code + '.');
    },

    addCustom() {
      const brand = $('cuBrand').value.trim(), model = $('cuModel').value.trim(), code = $('cuBand').value.trim() || 'Band';
      const lo = Number($('cuLo').value), hi = Number($('cuHi').value), step = Number($('cuStep').value);
      if (!brand || !model) return App.banner('Enter a brand and model.');
      if (!(lo > 25 && hi > lo + 0.1)) return App.banner('Enter the band range, e.g. 542 to 572.');
      App.state.customDevices.push({ id: 'c' + Date.now().toString(36), brand, model, desc: 'Added by you', kind: $('cuKind').value, tuning: 'direct', step, verified: false, custom: true, bands: [{ code, lo, hi, step }] });
      App.save(); this.render(); Workbench.fillBrands();
      for (const id of ['cuBrand', 'cuModel', 'cuBand', 'cuLo', 'cuHi']) $(id).value = '';
      App.banner('Saved ' + brand + ' ' + model + '. It is now in the Workbench brand list.');
    }
  };

  window.TvTab = TvTab;
  window.LibTab = LibTab;
})();
