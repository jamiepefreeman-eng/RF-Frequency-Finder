# RF Frequency Finder

A Freeman Creative app for finding safe wireless mic and in-ear monitor frequencies, in the spirit of Shure Wireless Workbench. It runs on Mac and Windows and uses a low-cost USB RTL-SDR dongle (for example the Nooelec NESDR SMArt v5 or RTL-SDR Blog V4) as its scanner.

## What it does

**Scan**
- Live spectrum plot with peak hold, plus a busy threshold you set in dB above the noise floor
- Waterfall (newest on top) to catch signals that come and go
- **TV stations**: on-air channels are found automatically and shaded blue. You can also mark channels by hand on the TV Stations tab.
- **Detected signals** table: TV, narrow carriers (likely other mics or in-ears) and wideband signals. Your own frequencies are labelled.
- **Open frequency finder**: quiet stretches away from TV and other signals, widest first
- Zoom with the scroll wheel, drag to pan, double-click to reset
- Presets: UHF 470–616 MHz, 900 MHz 902–928 MHz, "My gear only", or a custom range
- Save and open scans. Open also reads CSV scans from WWB and RF Explorer.
- Export a CSV that Shure Wireless Workbench can import

**Mic Workbench**
- Pick brand → model → band → quantity. Mics and in-ears can be mixed.
- **Find safe frequencies** works out a frequency for every channel that is:
  - clear of TV channels (with a 250 kHz guard), the reserved 608–698 MHz ranges and every scanned signal (300 kHz guard)
  - spaced from your other units: 350 kHz mic to mic, 600 kHz for anything involving an in-ear
  - clear of 3rd-order (±100 kHz) and 5th-order (±50 kHz) intermod products
- Lock a channel you can't change, then recalculate the rest
- **Check what I typed**: enter the frequencies you're already using and see every problem
- Frequency plan view, an RF check summary, CSV export and a printable setup sheet
- Uses every saved scan, so in-ears on 900 MHz and mics on UHF are both covered

**Device Library**
- Shure (BLX, SLX-D+, QLX-D, PSM 300), Sennheiser (EW-D, EW-DX), Phenyx Pro (PTU-71, PTU-7000, PTM-10, PTM-11, PTM-22), CAD Audio, MIPRO, Audio-Technica and generic models
- ✓ marks ranges checked against the maker's specs (December 2026). Models without a range ask for the one printed on your unit's label.
- **Add your own model** with its band and tuning step
- **Channel list**: for units that tune by Group/Channel (like Shure BLX), paste the frequencies from the maker's frequency chart. The Workbench then picks only from that list.

**Demo mode**: if no scanner software is found, the app runs on made-up data, clearly labelled DEMO, so you can try everything before the dongle arrives.

> Levels are in **dB relative to the dongle** (RTL-SDRs aren't calibrated in dBm). The app works from the difference between each signal and the noise floor, which is what matters for finding open frequencies.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start
```

Run the logic tests with `npm test`.

## Build an installer

```bash
npm run dist:mac   # on a Mac   → dist/RF Frequency Finder-<version>.dmg
npm run dist:win   # on Windows → dist/RF Frequency Finder Setup <version>.exe
```

Ready-made installers are on the GitHub **Releases** page (right side of the repo page). To make a new release: bump the version in `package.json`, then on GitHub go to **Releases → Draft a new release**, enter a tag such as `v0.1.1` and press **Publish**. GitHub builds the Mac and Windows installers and attaches them to the release (allow 10–20 minutes). The builds are not code-signed:
- **Mac**: the first time, right-click the app → **Open** → **Open**.
- **Windows**: SmartScreen → **More info** → **Run anyway**.

## Scanner setup

The app drives the dongle with `rtl_power` from the free rtl-sdr tools. Plug the dongle in, attach its antenna (extend the telescopic antenna to about 13 cm for UHF), then do the following for your computer:

### Mac
1. Install [Homebrew](https://brew.sh) if you don't have it.
2. In Terminal: `brew install librtlsdr`
3. Start the app. The status pill should say **RTL-SDR ready**.

### Windows
1. Download the latest Windows release of the rtl-sdr tools from the **rtl-sdr-blog** project on GitHub (`rtlsdrblog/rtl-sdr-blog` → Releases). The x64 zip contains `rtl_power.exe` and its DLLs.
2. Copy `rtl_power.exe` **and all the .dll files** into `vendor/rtl-sdr/win/` before building. Or put them in a folder on your PATH.
3. Install the USB driver with **Zadig** (zadig.akeo.ie): Options → List All Devices → pick **Bulk-In, Interface (Interface 0)** → **WinUSB** → Replace Driver.
4. Start the app. The status pill should say **RTL-SDR ready**.

Anything in `vendor/rtl-sdr/<mac|win>/` is bundled into the installer, so the finished app carries its own scanner tools.

**Troubleshooting**
- *No scanner found*: plug the dongle in, or try a different USB port.
- *Scanner is busy*: close other SDR apps (SDR#, GQRX, CubicSDR).
- *Windows permission error*: redo the Zadig step.

## Using it at a venue

1. Turn **off** all your own transmitters. Scan **UHF 470–616** for a minute or two, so peak hold catches signals that come and go. Set **Gain** to a fixed value (40 dB is a good start) rather than Auto.
   - A transmitter close to the antenna overloads the dongle and shows extra false spikes either side of it. When you check your own gear, keep it several metres from the antenna.
   - Spikes labelled *Possible dongle spur* sit on multiples of 28.8 MHz and may be made inside the dongle itself.
2. If any in-ears or mics are 900 MHz models, switch to the **900 MHz** preset and scan that too.
3. On **TV Stations**, tick any local channels the scan missed (look them up on RabbitEars.info).
4. On **Mic Workbench**, add your gear and press **Find safe frequencies**.
5. Set each unit, turn everything on, and walk the room listening to each one.
6. Optional: rescan with your gear on to confirm each one shows up where it should.

## Project layout

```
src/main/       Electron main process: window, rtl_power scanner, file dialogs
src/shared/     Pure logic, shared by the app and the tests:
                rtlpower.js (parser), analysis.js (TV/signal/open-window detection),
                coordination.js (frequency + intermod engine), devices.js (library),
                tv.js (channel table), demo.js
src/renderer/   The window: Scan, Workbench, TV Stations and Library tabs
build/          App icons (icns, ico, png)
vendor/rtl-sdr/ Scanner tools bundled into installers (you add these)
test/           Logic tests (node --test)
```

© 2026 Freeman Creative
