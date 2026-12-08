/* Device library: makes, models and their tuning bands.
 *
 * "verified": band edges were checked against the manufacturer's spec sheet
 * or a major dealer's listing (Dec 2026). Models with no bands ask the user
 * to enter the range printed on their receiver/transmitter label.
 * Users can add their own models in the Library tab (stored locally). */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.RFF = Object.assign(root.RFF || {}, m);
})(typeof self !== 'undefined' ? self : this, function () {
  const B = (code, lo, hi, step) => ({ code, lo, hi, step });

  const LIBRARY = [
    // ---------- Shure ----------
    { id: 'shure-blx', brand: 'Shure', model: 'BLX', desc: 'BLX2 handheld / BLX1 bodypack, BLX4 receiver', kind: 'mic', tuning: 'group-channel', step: 0.025, verified: true,
      bands: [B('H9', 512, 542), B('H10', 542, 572), B('H11', 572, 596), B('J11', 596, 608)],
      howTo: 'Set the Group and Channel on the BLX4 receiver whose frequency matches (load the BLX channel list in Library), then sync the transmitter.' },
    { id: 'shure-slxdplus', brand: 'Shure', model: 'SLX-D+', desc: 'Digital, SLXD4/SLXD4D receiver', kind: 'mic', tuning: 'direct', step: 0.025, verified: true,
      bands: [B('G57', 470, 608)], howTo: 'Enter the frequency on the receiver, then sync the transmitter.' },
    { id: 'shure-qlxd', brand: 'Shure', model: 'QLX-D', desc: 'Digital, QLXD4 receiver', kind: 'mic', tuning: 'direct', step: 0.025, verified: true,
      bands: [B('G50', 470, 534)], howTo: 'Enter the frequency on the receiver, then sync the transmitter.' },
    { id: 'shure-psm300', brand: 'Shure', model: 'PSM 300', desc: 'P3T transmitter, P3R/P3RA bodypack', kind: 'iem', tuning: 'group-channel', step: 0.025, verified: true,
      bands: [B('G20', 488, 512)], howTo: 'Set the Group and Channel on the P3T whose frequency matches (load the channel list in Library), then sync the bodypack.' },
    { id: 'shure-other', brand: 'Shure', model: 'Other Shure model', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },

    // ---------- Sennheiser ----------
    { id: 'senn-ewd', brand: 'Sennheiser', model: 'EW-D', desc: 'Evolution Wireless Digital', kind: 'mic', tuning: 'direct', step: 0.025, verified: true,
      bands: [B('Q1-6', 470.2, 526), B('R1-6', 520, 576), B('R4-9', 552, 607.8)], howTo: 'Enter the frequency on the receiver (or Smart Assist app), then sync.' },
    { id: 'senn-ewdx', brand: 'Sennheiser', model: 'EW-DX', desc: 'Evolution Wireless Digital X', kind: 'mic', tuning: 'direct', step: 0.025, verified: true,
      bands: [B('Q1-9', 470.2, 550), B('R1-9', 520, 607.8)], howTo: 'Enter the frequency on the receiver, then sync.' },
    { id: 'senn-iemg4', brand: 'Sennheiser', model: 'ew IEM G4', desc: 'In-ear: SR transmitter, EK bodypack', kind: 'iem', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'senn-other', brand: 'Sennheiser', model: 'Other Sennheiser model', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },

    // ---------- Phenyx Pro ----------
    { id: 'phenyx-ptu71', brand: 'Phenyx Pro', model: 'PTU-71', desc: 'Dual handheld/bodypack, PWR-71 receiver', kind: 'mic', tuning: 'direct', step: 0.25, verified: true,
      bands: [B('Receiver ch 1', 536.57, 561.32, 0.25), B('Receiver ch 2', 562.37, 587.12, 0.25)], howTo: 'Set this frequency on the PWR-71 channel, then sync the mic.' },
    { id: 'phenyx-ptu7000', brand: 'Phenyx Pro', model: 'PTU-7000', desc: '4-channel, PWR-7000 receiver', kind: 'mic', tuning: 'direct', step: 0.025, verified: false,
      bands: [B('Receiver ch 2', 554.8, 566.5), B('Receiver ch 3', 571.3, 583), B('Receiver ch 4', 587.8, 599.5)], howTo: 'PWR-7000: set the channel frequency, then IR-sync. Each receiver channel has its own range (ch 1: check the label).' },
    { id: 'phenyx-ptm10', brand: 'Phenyx Pro', model: 'PTM-10', desc: 'Stereo in-ear, PMT-1 transmitter', kind: 'iem', tuning: 'direct', step: 0.025, verified: true,
      bands: [B('500 MHz', 555, 575), B('900 MHz', 905, 925)], howTo: 'PMT-1: set the frequency, then sync each bodypack. Pick the listed frequency closest to this one, then re-check.' },
    { id: 'phenyx-ptm11', brand: 'Phenyx Pro', model: 'PTM-11', desc: 'Mono in-ear, 50 frequencies', kind: 'iem', tuning: 'direct', step: 0.25, verified: true,
      bands: [B('500 MHz', 530.05, 542.3, 0.25), B('900 MHz', 902.35, 914.6, 0.25)], howTo: 'Transmitter: set the frequency, then sync bodypacks.' },
    { id: 'phenyx-ptm22', brand: 'Phenyx Pro', model: 'PTM-22', desc: 'Dual-mix mono in-ear, 2 x 50 frequencies', kind: 'iem', tuning: 'direct', step: 0.25, verified: true,
      bands: [B('500 MHz', 530.05, 554.8, 0.25), B('900 MHz', 902.35, 927.6, 0.25)], howTo: 'Transmitter: set each channel, then sync bodypacks.' },
    { id: 'phenyx-other', brand: 'Phenyx Pro', model: 'Other Phenyx Pro model', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },

    // ---------- Others: range comes from the label ----------
    { id: 'cad-gxl', brand: 'CAD Audio', model: 'GXL UHF series', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'cad-other', brand: 'CAD Audio', model: 'Other CAD model', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'mipro-act', brand: 'MIPRO', model: 'ACT series', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'mipro-iem', brand: 'MIPRO', model: 'MI series in-ear', desc: 'Enter the range from the label', kind: 'iem', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'at-3000', brand: 'Audio-Technica', model: '3000 Series', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'at-other', brand: 'Audio-Technica', model: 'Other A-T model', desc: 'Enter the range from the label', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'generic-mic', brand: 'Other brand', model: 'Wireless mic', desc: 'Any UHF mic: enter the range', kind: 'mic', tuning: 'direct', step: 0.025, verified: false, bands: [] },
    { id: 'generic-iem', brand: 'Other brand', model: 'In-ear monitor', desc: 'Any UHF in-ear: enter the range', kind: 'iem', tuning: 'direct', step: 0.025, verified: false, bands: [] }
  ];

  function brands(lib) { return Array.from(new Set(lib.map((d) => d.brand))); }
  function modelsFor(lib, brand) { return lib.filter((d) => d.brand === brand); }
  function find(lib, id) { return lib.find((d) => d.id === id) || null; }

  return { LIBRARY, brands, modelsFor, findDevice: find };
});
