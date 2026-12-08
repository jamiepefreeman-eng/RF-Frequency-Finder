/* App state, saved on this computer (localStorage) between sessions. */
(function () {
  const KEY = 'rff.v1';
  const DEFAULTS = {
    settings: { preset: '470-616', startMHz: 470, endMHz: 616, binKHz: 25, gain: 'auto', aboveFloor: 10,
      layers: { tv: true, open: true, mine: true, peak: true, imd: false } },
    inventory: [],      // [{id, deviceId, bandCode, lo?, hi?, qty}]
    channels: {},       // {channelId: {name, f, locked}}
    manualTv: [],       // TV channel numbers marked on air by the user
    customDevices: [],  // user-added models (same shape as the library)
    channelLists: {},   // {"deviceId|bandCode": [MHz,...]}
    lastScan: null      // {time, demo, sweeps:[peak-hold sweep per range]}
  };

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULTS));
      const s = JSON.parse(raw);
      const out = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), s);
      out.settings = Object.assign({}, DEFAULTS.settings, s.settings || {});
      out.settings.layers = Object.assign({}, DEFAULTS.settings.layers, (s.settings || {}).layers || {});
      return out;
    } catch (e) {
      return JSON.parse(JSON.stringify(DEFAULTS));
    }
  }

  let timer = null;
  function save(state) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('Could not save state', e); }
    }, 250);
  }

  window.Store = { load, save };
})();
