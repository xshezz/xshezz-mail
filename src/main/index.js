'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  nativeTheme,
  Menu,
  session
} = require('electron');

const { Store } = require('./store');
const { MailService } = require('./mail');
const { AIService } = require('./ai');
const { UpdateService } = require('./updater');
const { WebPanelService } = require('./webpanel');

app.setName('XShezz Mail');
app.setAppUserModelId('com.xshezz.mail');

const isDev = process.argv.includes('--dev');
const isSmoke = process.argv.includes('--smoke-test');
const screenshotArg = process.argv.find((arg) => arg.startsWith('--screenshot='));
const isScreenshot = Boolean(screenshotArg);
const demoScreenshot = isScreenshot;
const demoTheme = process.argv.includes('--demo-theme=light') ? 'light' : 'dark';
const screenshotPath = screenshotArg
  ? path.resolve(screenshotArg.slice('--screenshot='.length))
  : '';

if (isSmoke || isScreenshot) {
  const tempName = isScreenshot ? 'xshezz-mail-screenshot' : 'xshezz-mail-smoke';
  const tempDir = path.join(app.getPath('temp'), tempName);
  // Her test çalıştırması temiz bir veri diziniyle başlasın; demo tohumlama
  // ikinci kez çalıştığında "hesap zaten ekli" hatası oluşmasın.
  try {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
  } catch {
    /* kilitli dosya varsa Electron kendi dizinini oluşturur */
  }
  app.setPath('userData', tempDir);
} else {
  // Sabit klasör: güncellemeler ve yeniden kurulumlarda hesaplar korunur.
  app.setPath('userData', path.join(app.getPath('appData'), 'XShezz Mail'));
}

let mainWindow = null;
let store = null;
let mail = null;
let ai = null;
let updater = null;
let webPanel = null;
let updateTimer = null;
let rendererReady = false;
let screenshotDone = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock && !isSmoke && !isScreenshot) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function log(...args) {
  console.log('[XShezz Mail]', ...args);
}

function publicSnapshot() {
  return {
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    isDev,
    isDemo: demoScreenshot,
    dataDir: app.getPath('userData'),
    secureStorage: store.secureStorage,
    state: store.publicState(),
    providers: mail.providers(),
    ai: ai.status(),
    updates: updater.getState(),
    web: webPanel.info()
  };
}

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function setupIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, payload) => {
      try {
        return await fn(payload, event);
      } catch (err) {
        const message = err && err.message ? err.message : 'Beklenmeyen bir hata oluştu.';
        throw new Error(message);
      }
    });
  };

  handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    dataDir: app.getPath('userData'),
    isDev,
    isDemo: demoScreenshot
  }));

  handle('app:bootstrap', () => {
    nativeTheme.themeSource = store.getSettings().theme.mode || 'dark';
    return publicSnapshot();
  });

  handle('app:renderer-ready', async (_, event) => {
    rendererReady = true;
    if (isScreenshot) {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win) await captureScreenshot(win);
    }
    return { ok: true };
  });

  handle('app:relaunch', () => {
    app.relaunch();
    app.exit(0);
  });

  handle('app:open-external', async (url) => {
    if (!/^https?:\/\/|^mailto:/i.test(String(url || ''))) throw new Error('Bu bağlantı açılamaz.');
    await shell.openExternal(url);
    return { ok: true };
  });

  handle('settings:update', async (patch) => {
    const safe = sanitizeSettingsPatch(patch || {});
    store.updateSettings(safe);
    const settings = store.getSettings();
    nativeTheme.themeSource = settings.theme.mode || 'dark';
    if (safe.web) {
      await webPanel.start();
    }
    return { ok: true, state: store.publicState(), web: webPanel.info(), ai: ai.status() };
  });

  handle('secrets:set', ({ name, value }) => {
    const allowed = { openai: 'ai:openai', gemini: 'ai:gemini', relay: 'smtp-relay-password' };
    if (!allowed[name]) throw new Error('Bilinmeyen gizli anahtar.');
    store.setSecret(allowed[name], String(value || ''));
    return { ok: true, secretFlags: store.publicState().secretFlags, ai: ai.status() };
  });

  handle('secrets:clear', (name) => {
    const allowed = { openai: 'ai:openai', gemini: 'ai:gemini', relay: 'smtp-relay-password' };
    if (!allowed[name]) throw new Error('Bilinmeyen gizli anahtar.');
    store.deleteSecret(allowed[name]);
    return { ok: true, secretFlags: store.publicState().secretFlags, ai: ai.status() };
  });

  handle('profiles:add', (profile) => {
    store.addProfile(profile || {});
    return { ok: true, state: store.publicState() };
  });

  handle('profiles:update', ({ id, patch }) => {
    store.updateProfile(id, patch || {});
    return { ok: true, state: store.publicState() };
  });

  handle('profiles:remove', (id) => {
    store.removeProfile(id);
    return { ok: true, state: store.publicState() };
  });

  handle('profiles:switch', (id) => {
    store.setActiveProfile(id);
    return { ok: true, state: store.publicState() };
  });

  handle('accounts:add', (account) => {
    const created = store.addAccount(account || {});
    return { ok: true, account: created, state: store.publicState() };
  });

  handle('accounts:update', ({ id, patch }) => {
    const updated = store.updateAccount(id, patch || {});
    return { ok: true, account: updated, state: store.publicState() };
  });

  handle('accounts:remove', (id) => {
    store.removeAccount(id);
    return { ok: true, state: store.publicState() };
  });

  handle('accounts:providers', () => ({ ok: true, providers: mail.providers() }));

  handle('accounts:test', async (payload) => {
    const input = payload || {};
    let draft = { ...(input.draft || {}) };
    let password = String(input.password || '');
    if (draft.id) {
      const existing = store.getRawAccount(draft.id);
      if (existing) {
        draft = { ...existing, ...draft, imap: draft.imap || existing.imap, smtp: draft.smtp || existing.smtp };
        if (!password) password = store.getSecret(`account:${existing.id}`);
      }
    }
    const result = await mail.testDraft(draft, password);
    return { ok: true, result };
  });

  handle('mail:folders', (accountId) => mail.folders(accountId));

  handle('mail:list', (payload) => {
    return mail.listMessages(payload.accountId, payload.folder, { limit: payload.limit });
  });

  handle('mail:message', (payload) => {
    return mail.message(payload.accountId, payload.folder, payload.uid, { allowImages: Boolean(payload.allowImages) });
  });

  handle('mail:action', async (payload) => {
    const result = await mail.performAction(payload.accountId, payload);
    return { ok: true, ...result };
  });

  handle('mail:send', (payload) => mail.send(payload.accountId, payload));

  handle('mail:draft', (payload) => mail.saveDraft(payload.accountId, payload.message || payload));

  handle('mail:pick-attachments', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Dosya ekle',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Tüm dosyalar', extensions: ['*'] }
      ]
    });
    if (result.canceled) return { ok: true, canceled: true, files: [] };
    const files = [];
    let total = 0;
    for (const file of result.filePaths.slice(0, 20)) {
      try {
        const stat = fs.statSync(file);
        if (total + stat.size > 25 * 1024 * 1024) break;
        total += stat.size;
        files.push({ path: file, name: path.basename(file), size: stat.size });
      } catch {
        /* yoksay */
      }
    }
    return { ok: true, files };
  });

  handle('mail:save-attachment', async (payload) => {
    const message = await mail.message(payload.accountId, payload.folder, payload.uid, { allowImages: false });
    const att = (message.attachments || [])[payload.index];
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Eki kaydet',
      defaultPath: att?.filename || payload.filename || 'ek'
    });
    if (result.canceled || !result.filePath) return { ok: true, canceled: true };
    await mail.saveAttachment(payload.accountId, payload.folder, payload.uid, payload.index, result.filePath);
    return { ok: true, path: result.filePath };
  });

  handle('ai:chat', ({ messages, system, temperature, maxTokens } = {}) => {
    return ai.chat({ messages, system, temperature, maxTokens });
  });

  handle('ai:status', () => ai.status());

  handle('ai:test', () => ai.test());

  handle('ai:command', (payload) => {
    const messages = Array.isArray(payload.messages) ? payload.messages.slice(0, 100) : [];
    return ai.command({
      text: String(payload.text || '').slice(0, 2000),
      folder: payload.folder || { path: 'INBOX', kind: 'inbox', name: 'Gelen Kutusu' },
      folders: Array.isArray(payload.folders) ? payload.folders.slice(0, 100) : [],
      messages
    });
  });

  handle('updater:state', () => updater.getState());
  handle('updater:check', () => updater.check({ manual: true }));
  handle('updater:download', () => updater.download());
  handle('updater:cancel', () => updater.cancelDownload());
  handle('updater:install', () => updater.install());
  handle('updater:open-release', () => {
    updater.openReleasePage();
    return { ok: true };
  });

  handle('web:status', () => webPanel.info());
  handle('web:restart', async () => {
    await webPanel.start();
    return webPanel.info();
  });
  handle('web:open', async () => {
    const info = webPanel.info();
    if (!info.running) throw new Error('Web paneli çalışmıyor. Önce etkinleştirin.');
    await shell.openExternal(`${info.url}#token=${info.token}`);
    return { ok: true };
  });
  handle('web:regenerate-token', async () => {
    const token = crypto.randomBytes(18).toString('hex');
    store.updateSettings({ web: { token } });
    await webPanel.start();
    return webPanel.info();
  });

  handle('data:open-folder', async () => {
    const dir = app.getPath('userData');
    const error = await shell.openPath(dir);
    if (error) throw new Error(error);
    return { ok: true, path: dir };
  });

  handle('data:export', async () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'XShezz Mail verilerini dışa aktar',
      defaultPath: `XShezz-Mail-yedek-${stamp}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: true, canceled: true };
    fs.writeFileSync(result.filePath, JSON.stringify(store.exportData(), null, 2), { mode: 0o600 });
    return { ok: true, path: result.filePath };
  });

  handle('dialog:choose-image', async (kind) => {
    const isWallpaper = kind === 'wallpaper';
    const result = await dialog.showOpenDialog(mainWindow, {
      title: isWallpaper ? 'Arka plan görseli seç' : 'Uygulama simgesi seç',
      properties: ['openFile'],
      filters: [{ name: 'Görseller', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (result.canceled || !result.filePaths[0]) return { ok: true, canceled: true };
    const file = result.filePaths[0];
    const stat = fs.statSync(file);
    const limit = isWallpaper ? 8 * 1024 * 1024 : 2 * 1024 * 1024;
    if (stat.size > limit) throw new Error(`Görsel çok büyük (en fazla ${Math.round(limit / 1024 / 1024)} MB).`);
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const data = fs.readFileSync(file).toString('base64');
    return { ok: true, dataUrl: `data:${mime};base64,${data}` };
  });

  handle('window:minimize', (_, event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
    return { ok: true };
  });
  handle('window:toggle-maximize', (_, event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return { ok: false };
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return { ok: true, maximized: win.isMaximized() };
  });
  handle('window:close', (_, event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
    return { ok: true };
  });
  handle('window:is-maximized', (_, event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return { ok: true, maximized: Boolean(win?.isMaximized()) };
  });
}

function sanitizeSettingsPatch(patch) {
  const out = {};
  const clamp = (value, min, max, fallback) => {
    const num = Number(value);
    return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback;
  };
  if (patch.language !== undefined) out.language = patch.language === 'en' ? 'en' : 'tr';
  if (patch.appName !== undefined) out.appName = String(patch.appName).slice(0, 40) || 'XShezz Mail';
  if (patch.logoDataUrl !== undefined) {
    const value = String(patch.logoDataUrl || '');
    if (!value || /^data:image\/(png|jpeg|webp);base64,/i.test(value)) {
      out.logoDataUrl = value.slice(0, 3_000_000);
    }
  }
  if (patch.customWallpaperDataUrl !== undefined) {
    const value = String(patch.customWallpaperDataUrl || '');
    if (!value || /^data:image\/(png|jpeg|webp);base64,/i.test(value)) {
      out.customWallpaperDataUrl = value.slice(0, 12_000_000);
    }
  }
  if (patch.notifications !== undefined) out.notifications = Boolean(patch.notifications);
  if (patch.theme && typeof patch.theme === 'object') {
    const mode = ['light', 'dark', 'system'].includes(patch.theme.mode) ? patch.theme.mode : undefined;
    out.theme = {
      ...(mode ? { mode } : {}),
      accent: /^#[0-9a-f]{6}$/i.test(String(patch.theme.accent || '')) ? patch.theme.accent : undefined,
      accent2: /^#[0-9a-f]{6}$/i.test(String(patch.theme.accent2 || '')) ? patch.theme.accent2 : undefined,
      glass: patch.theme.glass !== undefined ? clamp(patch.theme.glass, 20, 92, 62) : undefined,
      radius: patch.theme.radius !== undefined ? clamp(patch.theme.radius, 8, 32, 20) : undefined,
      wallpaper: ['aurora', 'mesh', 'midnight', 'sand', 'custom', 'plain'].includes(patch.theme.wallpaper)
        ? patch.theme.wallpaper
        : undefined,
      density: ['comfortable', 'compact'].includes(patch.theme.density) ? patch.theme.density : undefined,
      fontScale: patch.theme.fontScale !== undefined ? clamp(patch.theme.fontScale, 0.85, 1.2, 1) : undefined
    };
    for (const key of Object.keys(out.theme)) if (out.theme[key] === undefined) delete out.theme[key];
  }
  if (patch.update && typeof patch.update === 'object') {
    out.update = {
      enabled: patch.update.enabled !== undefined ? Boolean(patch.update.enabled) : undefined,
      owner: patch.update.owner !== undefined ? String(patch.update.owner).replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 60) : undefined,
      repo: patch.update.repo !== undefined ? String(patch.update.repo).replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80) : undefined,
      manifestUrl:
        patch.update.manifestUrl !== undefined
          ? String(patch.update.manifestUrl).trim().slice(0, 500)
          : undefined,
      autoCheck: patch.update.autoCheck !== undefined ? Boolean(patch.update.autoCheck) : undefined
    };
    for (const key of Object.keys(out.update)) if (out.update[key] === undefined) delete out.update[key];
  }
  if (patch.ai && typeof patch.ai === 'object') {
    const allowedProvider = ['free', 'openai', 'gemini', 'ollama'];
    out.ai = {
      provider: allowedProvider.includes(patch.ai.provider) ? patch.ai.provider : undefined,
      freeEndpoint: patch.ai.freeEndpoint !== undefined ? String(patch.ai.freeEndpoint).trim().slice(0, 300) : undefined,
      freeModel: patch.ai.freeModel !== undefined ? String(patch.ai.freeModel).slice(0, 80) : undefined,
      openaiModel: patch.ai.openaiModel !== undefined ? String(patch.ai.openaiModel).slice(0, 80) : undefined,
      openaiBaseUrl: patch.ai.openaiBaseUrl !== undefined ? String(patch.ai.openaiBaseUrl).trim().slice(0, 300) : undefined,
      geminiModel: patch.ai.geminiModel !== undefined ? String(patch.ai.geminiModel).slice(0, 80) : undefined,
      ollamaUrl: patch.ai.ollamaUrl !== undefined ? String(patch.ai.ollamaUrl).trim().slice(0, 300) : undefined,
      ollamaModel: patch.ai.ollamaModel !== undefined ? String(patch.ai.ollamaModel).slice(0, 80) : undefined,
      shareEmailContext: patch.ai.shareEmailContext !== undefined ? Boolean(patch.ai.shareEmailContext) : undefined
    };
    for (const key of Object.keys(out.ai)) if (out.ai[key] === undefined) delete out.ai[key];
  }
  if (patch.privacy && typeof patch.privacy === 'object') {
    out.privacy = {
      loadRemoteImages: patch.privacy.loadRemoteImages !== undefined ? Boolean(patch.privacy.loadRemoteImages) : undefined
    };
  }
  if (patch.web && typeof patch.web === 'object') {
    out.web = {
      enabled: patch.web.enabled !== undefined ? Boolean(patch.web.enabled) : undefined,
      port: patch.web.port !== undefined ? Math.round(clamp(patch.web.port, 1024, 65535, 4377)) : undefined,
      bindLan: patch.web.bindLan !== undefined ? Boolean(patch.web.bindLan) : undefined
    };
    for (const key of Object.keys(out.web)) if (out.web[key] === undefined) delete out.web[key];
  }
  return out;
}

function createWindow() {
  const windowIcon = path.join(__dirname, '..', '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1450,
    height: 900,
    minWidth: 980,
    minHeight: 660,
    show: false,
    backgroundColor: demoTheme === 'light' ? '#eef1fb' : '#090b14',
    title: 'XShezz Mail',
    icon: fs.existsSync(windowIcon) ? windowIcon : undefined,
    frame: process.platform === 'darwin',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    trafficLightPosition: process.platform === 'darwin' ? { x: 18, y: 17 } : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      webSecurity: true,
      offscreen: isScreenshot,
      backgroundThrottling: false
    }
  });

  if (process.platform !== 'darwin') mainWindow.setMenu(null);
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: 'XShezz Mail',
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' }
          ]
        },
        {
          label: 'Düzen',
          submenu: [
            { role: 'undo', label: 'Geri Al' },
            { role: 'redo', label: 'Yinele' },
            { type: 'separator' },
            { role: 'cut', label: 'Kes' },
            { role: 'copy', label: 'Kopyala' },
            { role: 'paste', label: 'Yapıştır' },
            { role: 'selectAll', label: 'Tümünü Seç' }
          ]
        },
        {
          label: 'Pencere',
          submenu: [{ role: 'minimize', label: 'Küçült' }, { role: 'zoom', label: 'Yakınlaştır' }, { role: 'close', label: 'Kapat' }]
        }
      ])
    );
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());

  mainWindow.on('maximize', () => broadcast('window:maximized', { maximized: true }));
  mainWindow.on('unmaximize', () => broadcast('window:maximized', { maximized: false }));

  mainWindow.on('close', () => {
    if (store) {
      try {
        const bounds = mainWindow.getNormalBounds();
        store.updateSettings({
          windowBounds: {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height
          }
        });
      } catch {
        /* yoksay */
      }
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (!isScreenshot) mainWindow.show();
  });

  const query = {};
  if (demoScreenshot) query.demo = '1';
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { query });
  if (isScreenshot) {
    mainWindow.webContents.on('console-message', (_event, _level, message) => {
      console.log('[renderer]', message);
    });
    // Renderer hazır sinyali gecikirse ekran görüntüsü yine de alınsın.
    setTimeout(() => {
      if (!screenshotDone && mainWindow) captureScreenshot(mainWindow);
    }, 8000);
  }
  mainWindow.webContents.on('did-finish-load', () => {
    if (isDev && !isScreenshot) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function captureScreenshot(win) {
  if (screenshotDone) return;
  screenshotDone = true;
  await new Promise((resolve) => setTimeout(resolve, 2600));
  try {
    const image = await win.webContents.capturePage();
    fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
    fs.writeFileSync(screenshotPath, image.toPNG());
    log('Ekran görüntüsü kaydedildi:', screenshotPath);
  } catch (err) {
    console.error('Ekran görüntüsü alınamadı:', err);
    process.exitCode = 1;
  }
  setTimeout(() => app.quit(), 300);
}

function seedDemoData() {
  store.updateSettings({
    appName: 'XShezz Mail',
    theme: {
      mode: demoTheme,
      accent: '#8b9dff',
      accent2: '#69e2d0',
      glass: 62,
      radius: 20,
      wallpaper: 'aurora',
      density: 'comfortable',
      fontScale: 1
    }
  });
  const profile = store.getProfiles()[0];
  store.updateProfile(profile.id, { name: 'xshezz', emoji: '🌌', color: '#8b9dff' });
  const account = store.addAccount({
    provider: 'xshezz',
    profileId: profile.id,
    name: 'xshezz',
    email: 'xshezz@mail.xshezz.com',
    username: 'xshezz',
    localStoreOnly: true
  });
  const raw = store.getRawAccount(account.id);
  mail.localEnsure(raw);
  const now = Date.now();
  const messages = [
    {
      uid: 1,
      subject: 'XShezz Mail 1.0 yayında ✨',
      from: [{ name: 'XShezz Mail Ekibi', address: 'ekip@mail.xshezz.com' }],
      to: [{ name: 'xshezz', address: 'xshezz@mail.xshezz.com' }],
      cc: [],
      bcc: [],
      date: new Date(now - 1000 * 60 * 8).toISOString(),
      seen: false,
      flagged: true,
      answered: false,
      messageId: '<demo-1@mail.xshezz.com>',
      html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:620px;color:#1a2035">
        <div style="padding:28px 32px;border-radius:18px;background:linear-gradient(135deg,#eef1ff,#e5f8f4);">
          <div style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#6f7a9b">XShezz Mail</div>
          <h1 style="font-size:28px;margin:12px 0 8px">Camsı tasarım, sınırsız profil.</h1>
          <p style="line-height:1.65;color:#43506f">Merhaba xshezz,<br><br>Yeni sürüm artık hazır. Gmail, Outlook ve Yandex dahil birçok sağlayıcıyı tek yerden yönetin. Yapay zekâ asistanı e-postalarınızı özetlesin, sizin yerinize taslak yazsın.</p>
          <div style="margin:22px 0">
            <span style="display:inline-block;padding:12px 20px;border-radius:12px;background:#5366e8;color:#fff;font-weight:600">Yenilikleri keşfet</span>
          </div>
          <ul style="line-height:1.9;color:#43506f;padding-left:20px">
            <li>Yeni camsı arayüz ve özelleştirilebilir temalar</li>
            <li>Çoklu hesap ve profil desteği</li>
            <li>ChatGPT &amp; Gemini destekli akıllı asistan</li>
          </ul>
          <p style="color:#8893b1;font-size:13px">Bu bir demo mesajıdır.</p>
        </div>
      </div>`,
      text: 'XShezz Mail 1.0 yayında. Yeni camsı tasarım, çoklu profil ve yapay zekâ destekli asistan.',
      preview: 'Yeni sürüm artık hazır. Gmail, Outlook ve Yandex dahil birçok sağlayıcıyı tek yerden yönetin…',
      size: 8400,
      attachments: [],
      folder: 'INBOX',
      local: true
    },
    {
      uid: 2,
      subject: 'Tasarım notları: Aurora teması',
      from: [{ name: 'Defne · Tasarım', address: 'defne@studio.mail' }],
      to: [{ name: 'xshezz', address: 'xshezz@mail.xshezz.com' }],
      date: new Date(now - 1000 * 60 * 54).toISOString(),
      seen: false,
      flagged: false,
      answered: false,
      messageId: '<demo-2@mail.xshezz.com>',
      html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:600px;color:#20263a"><h2 style="color:#1b2440">Aurora teması üzerine</h2><p style="line-height:1.7">Selam, camsı katmanların arkasındaki ışık geçişlerini yumuşattım. Koyu modda menekşe, aydınlık modda buz mavisi öne çıkıyor.</p><p style="line-height:1.7">Ayarlar ekranındaki canlı önizlemeyi de güncelledim. Göz atıp geri bildirim verir misin?</p><p style="color:#6b7697">— Defne</p></div>`,
      text: 'Aurora teması üzerine. Camsı katmanların arkasındaki ışık geçişlerini yumuşattım…',
      preview: 'Camsı katmanların arkasındaki ışık geçişlerini yumuşattım. Koyu modda menekşe…',
      size: 5200,
      attachments: [{ filename: 'aurora-tasarim.pdf', size: 182000, contentType: 'application/pdf' }],
      folder: 'INBOX',
      local: true
    },
    {
      uid: 3,
      subject: 'Hesap güvenliği bildirimi',
      from: [{ name: 'XShezz Hesap', address: 'guvenlik@mail.xshezz.com' }],
      to: [{ name: 'xshezz', address: 'xshezz@mail.xshezz.com' }],
      date: new Date(now - 1000 * 60 * 60 * 4).toISOString(),
      seen: true,
      flagged: false,
      answered: false,
      messageId: '<demo-3@mail.xshezz.com>',
      html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:560px;color:#26304a"><h3>Yeni cihazda oturum açıldı</h3><p style="line-height:1.7">Windows · XShezz Mail 1.0.0<br>Konum: İstanbul, Türkiye</p><p style="line-height:1.7">Bu siz değilseniz hesap parolanızı değiştirin.</p></div>`,
      text: 'Yeni cihazda oturum açıldı. Windows · XShezz Mail 1.0.0.',
      preview: 'Yeni cihazda oturum açıldı. Windows · XShezz Mail 1.0.0…',
      size: 3100,
      attachments: [],
      folder: 'INBOX',
      local: true
    },
    {
      uid: 4,
      subject: 'Haftalık özet: 24 yeni e-posta',
      from: [{ name: 'Yapay Zekâ Asistanı', address: 'asistan@mail.xshezz.com' }],
      to: [{ name: 'xshezz', address: 'xshezz@mail.xshezz.com' }],
      date: new Date(now - 1000 * 60 * 60 * 26).toISOString(),
      seen: true,
      flagged: false,
      answered: false,
      messageId: '<demo-4@mail.xshezz.com>',
      html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:600px"><h2>Haftalık özet</h2><p>Bu hafta 24 e-posta aldınız. Öne çıkanlar:</p><ul><li>Tasarım incelemesi — 3 yanıt bekliyor</li><li>Fatura — son ödeme 12 Aralık</li><li>Toplantı notları — 2 ek dosya</li></ul></div>`,
      text: 'Haftalık özet: 24 yeni e-posta. Öne çıkanlar…',
      preview: 'Bu hafta 24 e-posta aldınız. Tasarım incelemesi, fatura ve toplantı notları…',
      size: 4300,
      attachments: [],
      folder: 'INBOX',
      local: true
    },
    {
      uid: 5,
      subject: 'Proje dosyaları paylaşıldı',
      from: [{ name: 'Mert · Ürün', address: 'mert@studio.mail' }],
      to: [{ name: 'xshezz', address: 'xshezz@mail.xshezz.com' }],
      date: new Date(now - 1000 * 60 * 60 * 49).toISOString(),
      seen: true,
      flagged: false,
      answered: true,
      messageId: '<demo-5@mail.xshezz.com>',
      html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:580px"><p>Merhaba,</p><p>Son sürüm tasarım dosyalarını ve yol haritasını ekte paylaştım. Cuma günkü toplantıda üzerinden geçebiliriz.</p><p>Sevgiler,<br>Mert</p></div>`,
      text: 'Son sürüm tasarım dosyalarını ve yol haritasını ekte paylaştım.',
      preview: 'Son sürüm tasarım dosyalarını ve yol haritasını ekte paylaştım…',
      size: 6100,
      attachments: [{ filename: 'yol-haritasi.pdf', size: 245000, contentType: 'application/pdf' }],
      folder: 'INBOX',
      local: true
    }
  ];
  mail.localWrite(raw, 'INBOX', messages);
  mail.localWrite(raw, 'Sent', [
    {
      uid: 1,
      subject: 'Re: Tasarım notları: Aurora teması',
      from: [{ name: 'xshezz', address: 'xshezz@mail.xshezz.com' }],
      to: [{ name: 'Defne', address: 'defne@studio.mail' }],
      date: new Date(now - 1000 * 60 * 30).toISOString(),
      seen: true,
      flagged: false,
      html: '<p>Harika görünüyor, akşam inceleyeceğim. Teşekkürler!</p>',
      text: 'Harika görünüyor, akşam inceleyeceğim. Teşekkürler!',
      preview: 'Harika görünüyor, akşam inceleyeceğim. Teşekkürler!',
      size: 900,
      attachments: [],
      folder: 'Sent',
      local: true
    }
  ]);
}

async function runSmokeTest() {
  try {
    const profile = store.getProfiles()[0];
    const account = store.addAccount({
      provider: 'xshezz',
      profileId: profile.id,
      name: 'Smoke',
      email: 'smoke@mail.xshezz.com',
      username: 'smoke',
      localStoreOnly: true
    });
    const folders = await mail.folders(account.id);
    const sent = await mail.send(account.id, {
      to: 'test@example.com',
      subject: 'Smoke test',
      text: 'Merhaba'
    });
    const list = await mail.listMessages(account.id, 'Sent', { limit: 10 });
    const aiStatus = ai.status();
    const updateState = updater.getState();
    console.log(
      JSON.stringify(
        {
          ok: true,
          version: app.getVersion(),
          folders: folders.map((f) => f.path),
          sent: sent.ok,
          sentCount: list.total,
          ai: aiStatus.label,
          update: updateState.status,
          providers: mail.providers().length
        },
        null,
        2
      )
    );
    app.exit(0);
  } catch (err) {
    console.error('SMOKE TEST HATASI:', err);
    app.exit(1);
  }
}

app.whenReady().then(async () => {
  try {
    store = new Store();
    mail = new MailService(store);
    ai = new AIService(store);
    updater = new UpdateService(store, (state) => broadcast('updater:state', state));
    webPanel = new WebPanelService({ store, mail, ai });

    if (demoScreenshot) seedDemoData();
    if (isSmoke) {
      await runSmokeTest();
      return;
    }

    setupIpc();
    nativeTheme.themeSource = store.getSettings().theme.mode || 'dark';

    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

    if (!isScreenshot) {
      try {
        await webPanel.start();
      } catch (err) {
        log('Web paneli başlatılamadı:', err.message);
      }
    }

    createWindow();

    if (!isScreenshot && store.getSettings().update.enabled && store.getSettings().update.autoCheck) {
      setTimeout(() => updater.check({ manual: false }).catch(() => {}), 6000);
      updateTimer = setInterval(() => {
        if (store.getSettings().update.enabled) updater.check({ manual: false }).catch(() => {});
      }, 6 * 60 * 60 * 1000);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  } catch (err) {
    console.error('Uygulama başlatılamadı:', err);
    dialog.showErrorBox('XShezz Mail başlatılamadı', err.stack || err.message || String(err));
    app.exit(1);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isScreenshot || isSmoke) app.quit();
});

app.on('before-quit', () => {
  if (updateTimer) clearInterval(updateTimer);
  if (webPanel) webPanel.stop().catch(() => {});
});

process.on('uncaughtException', (err) => {
  console.error('Yakalanmamış hata:', err);
});
process.on('unhandledRejection', (err) => {
  console.error('İşlenmemiş promise reddi:', err);
});
