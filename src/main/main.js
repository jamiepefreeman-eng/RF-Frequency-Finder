const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { Scanner, findRtlPower } = require('./scanner');

let win = null;
const scanner = new Scanner();

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#121212',
    title: 'RF Frequency Finder',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Links open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { win = null; });
}

function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

ipcMain.handle('scanner:status', () => ({ rtlPower: findRtlPower(), running: scanner.running }));

ipcMain.handle('scan:start', (_e, opts) => scanner.start(
  opts,
  (sweep) => send('scan:sweep', sweep),
  (msg) => send('scan:error', msg),
  () => send('scan:stopped', null)
));

ipcMain.handle('scan:stop', () => { scanner.stop(); return true; });

ipcMain.handle('file:save', async (_e, { defaultName, content, filters }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters: filters || [{ name: 'CSV', extensions: ['csv'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, content, 'utf8');
  return r.filePath;
});

ipcMain.handle('file:open', async (_e, { filters }) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: filters || [{ name: 'Scan files', extensions: ['csv', 'txt', 'json'] }] });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  if (fs.statSync(p).size > 20 * 1024 * 1024) throw new Error('File is too large');
  return { name: path.basename(p), content: fs.readFileSync(p, 'utf8') };
});

ipcMain.handle('link:open', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });

app.whenReady().then(() => {
  if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }
  ]));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => scanner.stop());
app.on('window-all-closed', () => { scanner.stop(); if (process.platform !== 'darwin') app.quit(); });
