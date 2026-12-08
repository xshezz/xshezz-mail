'use strict';

/**
 * XShezz Mail — uygulama ikonu üretici
 * src/renderer/logo.svg dosyasını 1024×1024 PNG olarak build/icon.png içine yazar.
 * Kullanım: npm run icon
 */

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'src', 'renderer', 'logo.svg'), 'utf8');
const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
const target = path.join(root, 'build', 'icon.png');

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1024,
    height: 1024,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; width: 1024px; height: 1024px; overflow: hidden; background: transparent; }
  img { display: block; width: 1024px; height: 1024px; }
</style></head><body><img id="logo" alt="" src="${dataUrl}"></body></html>`;

  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await win.webContents.executeJavaScript(
    'new Promise((resolve) => { const image = document.getElementById("logo"); if (image.complete) resolve(true); else { image.onload = () => resolve(true); image.onerror = () => resolve(false); } })'
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  const png = image.toPNG();
  if (!png || png.length < 8000) throw new Error('İkon görüntüsü boş görünüyor.');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, png);
  console.log('İkon yazıldı:', target, `(${Math.round(png.length / 1024)} KB)`);
  win.destroy();
  app.quit();
}).catch((error) => {
  console.error('İkon üretilemedi:', error);
  app.exit(1);
});
