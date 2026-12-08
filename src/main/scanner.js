/* Runs rtl_power (from the rtl-sdr tools) and streams whole sweeps back.
 * Works with any RTL2832U dongle: Nooelec NESDR, RTL-SDR Blog V3/V4/V4L. */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { SweepAssembler } = require('../shared/rtlpower');

const EXE = process.platform === 'win32' ? 'rtl_power.exe' : 'rtl_power';
const OS_DIR = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux';

function candidates() {
  const list = [];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'rtl-sdr', EXE));
  list.push(path.join(__dirname, '..', '..', 'vendor', 'rtl-sdr', OS_DIR, EXE));
  if (process.platform === 'darwin') list.push('/opt/homebrew/bin/rtl_power', '/usr/local/bin/rtl_power');
  if (process.platform === 'linux') list.push('/usr/bin/rtl_power', '/usr/local/bin/rtl_power');
  for (const dir of (process.env.PATH || '').split(path.delimiter)) if (dir) list.push(path.join(dir, EXE));
  return list;
}

function findRtlPower() {
  for (const p of candidates()) {
    try { if (fs.statSync(p).isFile()) return p; } catch (e) { /* keep looking */ }
  }
  return null;
}

class Scanner {
  constructor() { this.proc = null; }

  get running() { return !!this.proc; }

  /* opts: {startMHz, endMHz, binKHz, gain ('auto' or dB), intervalSec}
   * onSweep(sweep), onError(message), onExit() */
  start(opts, onSweep, onError, onExit) {
    this.stop();
    const exe = findRtlPower();
    if (!exe) { onError('rtl_power was not found. See "Scanner setup" in the README.'); onExit(); return false; }
    const start = Number(opts.startMHz), end = Number(opts.endMHz), bin = Number(opts.binKHz) || 25;
    const args = ['-f', `${start}M:${end}M:${bin}k`, '-i', String(opts.intervalSec || 1), '-c', '20%'];
    if (opts.gain !== undefined && opts.gain !== 'auto') args.push('-g', String(opts.gain));
    if (opts.ppm) args.push('-p', String(opts.ppm));
    args.push('-');
    const asm = new SweepAssembler(start, end, bin / 1000, onSweep);
    let errText = '';
    const proc = spawn(exe, args, { windowsHide: true });
    this.proc = proc;
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => asm.write(d));
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d) => { errText = (errText + d).slice(-4000); });
    proc.on('error', (e) => onError('Could not start rtl_power: ' + e.message));
    proc.on('close', (code) => {
      asm.flush();
      if (this.proc === proc) this.proc = null;
      if (code && code !== 0 && !proc.killedByUser) onError(explain(errText) || ('rtl_power stopped (code ' + code + ').'));
      onExit();
    });
    return true;
  }

  stop() {
    if (!this.proc) return;
    this.proc.killedByUser = true;
    try { this.proc.kill(); } catch (e) { /* already gone */ }
    this.proc = null;
  }
}

function explain(stderr) {
  if (/No supported devices found/i.test(stderr)) return 'No scanner found. Plug in the SDR dongle and try again.';
  if (/usb_claim_interface error|LIBUSB_ERROR_BUSY|Device or resource busy/i.test(stderr)) return 'The scanner is busy. Close other SDR apps (or on Windows, install the WinUSB driver with Zadig).';
  if (/LIBUSB_ERROR_ACCESS|access denied/i.test(stderr)) return 'No permission to use the scanner. On Windows, install the WinUSB driver with Zadig.';
  const last = stderr.trim().split('\n').pop();
  return last ? 'Scanner error: ' + last : '';
}

module.exports = { Scanner, findRtlPower };
