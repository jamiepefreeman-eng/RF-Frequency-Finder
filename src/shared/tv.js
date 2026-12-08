/* North American UHF TV channel table (6 MHz channels).
 * Channel 14 starts at 470 MHz. After the 600 MHz repack, TV in Canada and the
 * US uses channels 14-36 (470-608 MHz). Channel 37 (608-614) is reserved for
 * radio astronomy. Works in Node (tests) and in the browser (window.RFF). */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.RFF = Object.assign(root.RFF || {}, m);
})(typeof self !== 'undefined' ? self : this, function () {
  const FIRST = 14;
  const LAST = 36;

  function channelRange(ch) {
    const lo = 470 + 6 * (ch - 14);
    return { ch, lo, hi: lo + 6 };
  }

  function uhfChannels() {
    const out = [];
    for (let ch = FIRST; ch <= LAST; ch++) out.push(channelRange(ch));
    return out;
  }

  function channelAt(mhz) {
    if (mhz < 470 || mhz >= 608) return null;
    return FIRST + Math.floor((mhz - 470) / 6);
  }

  // Bands that should never be used for wireless mics in Canada / US.
  const RESERVED = [
    { lo: 608, hi: 614, label: 'Ch 37 · radio astronomy' },
    { lo: 614, hi: 652, label: '600 MHz mobile (repacked)' },
    { lo: 663, hi: 698, label: '600 MHz mobile (repacked)' }
  ];

  return { uhfChannels, channelRange, channelAt, TV_FIRST: FIRST, TV_LAST: LAST, RESERVED };
});
