/* App start-up: tabs, scanner status, banner, saving. */
(function () {
  const $ = (id) => document.getElementById(id);

  const App = {
    state: Store.load(),
    tab: 'scan',
    scanner: null,

    save() { Store.save(this.state); },

    banner(msg) {
      const b = $('banner');
      if (!msg) { b.hidden = true; return; }
      b.textContent = msg; b.hidden = false;
      clearTimeout(this._bt);
      this._bt = setTimeout(() => { b.hidden = true; }, 12000);
    },

    async updateStatus() {
      try { this.scanner = await window.rff.status(); } catch (e) { this.scanner = { rtlPower: null }; }
      const dot = $('statusDot'), txt = $('statusText');
      dot.className = 'dot';
      if (Scan.running && Scan.demo) { dot.classList.add('warn'); txt.textContent = 'Demo mode · scanning'; }
      else if (Scan.running) { dot.classList.add('on'); txt.textContent = 'RTL-SDR · scanning'; }
      else if (this.scanner.rtlPower) txt.textContent = 'RTL-SDR ready';
      else { dot.classList.add('warn'); txt.textContent = 'No scanner software · demo mode'; }
      $('demoBadge').hidden = !(Scan.running && Scan.demo);
    },

    // Called when a new scan analysis is ready.
    scanUpdated() {
      if (this.tab === 'workbench') { Workbench.runCheck(true); Workbench.render(); }
      if (this.tab === 'tv') TvTab.render();
    },

    showTab(name) {
      this.tab = name;
      for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === name);
      for (const t of ['scan', 'workbench', 'tv', 'library']) $('tab-' + t).hidden = t !== name;
      if (name === 'scan') { Scan.reanalyze(); }
      if (name === 'workbench') { Workbench.runCheck(true); Workbench.render(); }
      if (name === 'tv') TvTab.render();
      if (name === 'library') LibTab.render();
    }
  };
  window.App = App;

  document.addEventListener('DOMContentLoaded', () => {
    for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => App.showTab(b.dataset.tab));
    for (const b of document.querySelectorAll('[data-link]')) b.addEventListener('click', () => window.rff.openLink(b.dataset.link));
    $('scanBtn').addEventListener('click', () => Scan.toggle());
    Workbench.init();
    LibTab.init();
    Scan.init();
    Workbench.runCheck(true);
    App.updateStatus();
  });
})();
