import { icon, logo } from './js/icons.js';

/* ============================================================
   XShezz Mail — Renderer
   Vanilla ES module UI, context-isolated Electron backend.
   ============================================================ */

const api = window.xshezz;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const isMac = navigator.platform.toLowerCase().includes('mac');

const FOLDER_LABELS = {
  inbox: 'Gelen Kutusu',
  sent: 'Gönderilenler',
  drafts: 'Taslaklar',
  spam: 'Gereksiz',
  trash: 'Çöp Kutusu',
  archive: 'Arşiv',
  flagged: 'Yıldızlı'
};
const FOLDER_ICONS = {
  inbox: 'inbox',
  sent: 'send',
  drafts: 'file',
  spam: 'shield',
  trash: 'trash',
  archive: 'archive',
  folder: 'folder',
  outbox: 'send'
};
const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const ACCENTS = ['#8b9dff', '#69e2d0', '#f4a5c8', '#ffb86c', '#7dd3fc', '#c084fc', '#f87171', '#a3e635'];
const EMOJIS = ['🌌', '🌊', '🌙', '☀️', '🪐', '🚀', '🦊', '🐼', '🦉', '🍀', '⚡', '🎧', '📬', '💎', '🔮', '🛰️'];

const state = {
  boot: null,
  settings: null,
  profiles: [],
  accounts: [],
  providers: [],
  activeProfileId: null,
  activeAccountId: null,
  providersById: {},
  aiStatus: null,
  update: null,
  web: null,
  isDemo: false,
  platform: 'win32',
  secretFlags: {},
  secureStorage: true,
  folders: [],
  foldersLoading: false,
  foldersError: '',
  folderPath: null,
  folderKind: 'inbox',
  messages: [],
  messagesLoading: false,
  messagesError: '',
  messagesTotal: 0,
  messagesOffline: false,
  messagesUpdatedAt: null,
  selectedUids: new Set(),
  selectionMode: false,
  activeUid: null,
  filter: 'all',
  search: '',
  currentMessage: null,
  messageLoading: false,
  messageError: '',
  showImages: false,
  messageCache: new Map(),
  accountUnread: {},
  messageToken: 0,
  listToken: 0,
  folderToken: 0,
  ai: {
    open: false,
    tab: 'chat',
    chat: [],
    plans: [],
    busy: false,
    commandBusy: false,
    contextEnabled: true,
    lastDraft: '',
    lastPrompt: ''
  },
  settingsOpen: false,
  settingsTab: 'appearance',
  compose: null,
  sidebarHidden: localStorage.getItem('xs.sidebar') === 'hidden',
  updateDismissedVersion: '',
  updateInstallTriggered: false,
  maxWindow: false,
  appearanceTimer: null,
  pendingAppearance: {},
  booted: false
};

/* ---------- Utilities ---------- */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function stripHtml(html) {
  const div = document.createElement('div');
  div.innerHTML = String(html || '');
  return (div.textContent || '').replace(/\s+/g, ' ').trim();
}

function cleanError(err) {
  return String((err && err.message) || err || 'Bilinmeyen hata')
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '');
}

async function invoke(fn, ...args) {
  try {
    return await fn(...args);
  } catch (err) {
    throw new Error(cleanError(err));
  }
}

function debounce(fn, delay = 400) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function deepMergeLocal(base, patch) {
  if (Array.isArray(base) || Array.isArray(patch)) return patch === undefined ? base : patch;
  if (typeof base !== 'object' || base === null) return patch === undefined ? base : patch;
  if (typeof patch !== 'object' || patch === null) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) out[key] = deepMergeLocal(base[key], value);
  return out;
}

function hashString(value) {
  let hash = 0;
  const text = String(value || '');
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

function avatarColors(seed) {
  const hue = hashString(seed) % 360;
  return {
    a: `hsl(${hue} 68% 66%)`,
    b: `hsl(${(hue + 42) % 360} 62% 48%)`
  };
}

function initials(name, email = '') {
  const source = String(name || email || '?').trim();
  if (!source) return '?';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toLocaleUpperCase('tr');
  return source.slice(0, 2).toLocaleUpperCase('tr');
}

function avatarHtml(seed, name, email, size = 'md') {
  const colors = avatarColors(seed || email || name);
  return `<span class="avatar avatar-${size}" style="--av-a:${colors.a};--av-b:${colors.b}">${escapeHtml(initials(name, email))}</span>`;
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (date.getFullYear() === now.getFullYear()) return `${date.getDate()} ${MONTHS_TR[date.getMonth()]}`;
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getFullYear()).slice(2)}`;
}

function formatFullDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function senderOf(message) {
  const from = message?.from?.[0];
  if (!from) return 'Bilinmeyen gönderen';
  return from.name || from.address || 'Bilinmeyen gönderen';
}

function senderAddress(message) {
  return message?.from?.[0]?.address || '';
}

function addressListText(list) {
  return (list || []).map((item) => item.name || item.address).filter(Boolean).join(', ');
}

function accentContrast(hex) {
  const clean = String(hex || '#8b9dff').replace('#', '');
  if (clean.length !== 6) return '#0d1020';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? '#0e1222' : '#ffffff';
}

function activeProfile() {
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0] || null;
}

function profileAccounts(profileId = state.activeProfileId) {
  return state.accounts.filter((a) => a.profileId === profileId);
}

function activeAccount() {
  return state.accounts.find((a) => a.id === state.activeAccountId) || null;
}

function providerOf(account) {
  return state.providersById[account?.provider] || { label: account?.provider || 'E-posta', color: account?.color };
}

function currentFolder() {
  return state.folders.find((f) => f.path === state.folderPath) || null;
}

function folderDisplayName(folder) {
  if (!folder) return 'Gelen Kutusu';
  return FOLDER_LABELS[folder.kind] || folder.name || folder.path;
}

function folderIconName(folder) {
  return FOLDER_ICONS[folder?.kind] || 'folder';
}

function visibleMessages() {
  const search = state.search.trim().toLocaleLowerCase('tr');
  return state.messages.filter((message) => {
    if (state.filter === 'unread' && message.seen) return false;
    if (state.filter === 'flagged' && !message.flagged) return false;
    if (!search) return true;
    const haystack = [
      message.subject,
      message.preview,
      senderOf(message),
      senderAddress(message),
      ...(message.to || []).map((t) => `${t.name} ${t.address}`)
    ]
      .join(' ')
      .toLocaleLowerCase('tr');
    return haystack.includes(search);
  });
}

function resolvedTheme() {
  const mode = state.settings?.theme?.mode || 'dark';
  if (mode === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return mode;
}

function currentLogo(size = 34) {
  if (state.settings?.logoDataUrl) {
    return `<img class="app-logo-img" src="${escapeAttr(state.settings.logoDataUrl)}" width="${size}" height="${size}" alt="XShezz Mail logo" />`;
  }
  return logo(size);
}

/* ---------- Toasts & dialogs ---------- */

function toast(message, type = 'info', duration = 4200) {
  const root = $('#toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast toast-${type}`;
  const iconName = type === 'success' ? 'checkCircle' : type === 'error' ? 'alert' : 'info';
  node.innerHTML = `<span class="toast-icon">${icon(iconName, 18)}</span><span class="toast-text">${escapeHtml(message)}</span><button class="toast-close" type="button" aria-label="Kapat">${icon('x', 14)}</button>`;
  root.appendChild(node);
  const close = () => {
    node.classList.add('toast-out');
    setTimeout(() => node.remove(), 220);
  };
  node.querySelector('.toast-close').addEventListener('click', close);
  setTimeout(close, duration);
}

function confirmDialog({ title = 'Emin misiniz?', message = '', confirmText = 'Onayla', cancelText = 'Vazgeç', danger = false } = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'dialog-backdrop';
    backdrop.innerHTML = `
      <div class="dialog glass" role="alertdialog" aria-modal="true">
        <div class="dialog-mark ${danger ? 'danger' : ''}">${icon(danger ? 'alert' : 'info', 22)}</div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
        <div class="dialog-actions">
          <button class="btn ghost" type="button" data-choice="cancel">${escapeHtml(cancelText)}</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" type="button" data-choice="ok">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    const finish = (value) => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') finish(false);
      if (event.key === 'Enter') finish(true);
    };
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) finish(false);
    });
    backdrop.querySelector('[data-choice="cancel"]').addEventListener('click', () => finish(false));
    backdrop.querySelector('[data-choice="ok"]').addEventListener('click', () => finish(true));
    document.addEventListener('keydown', onKey);
    setTimeout(() => backdrop.querySelector('[data-choice="ok"]')?.focus(), 30);
  });
}

function promptDialog({ title = 'Girdi', label = '', value = '', placeholder = '', confirmText = 'Tamam' } = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'dialog-backdrop';
    backdrop.innerHTML = `
      <div class="dialog glass" role="dialog" aria-modal="true">
        <h3>${escapeHtml(title)}</h3>
        <label class="dialog-field"><span>${escapeHtml(label)}</span><input class="input" type="text" value="${escapeAttr(value)}" placeholder="${escapeAttr(placeholder)}" /></label>
        <div class="dialog-actions">
          <button class="btn ghost" type="button" data-choice="cancel">Vazgeç</button>
          <button class="btn primary" type="button" data-choice="ok">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    const input = backdrop.querySelector('input');
    const finish = (result) => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') finish(null);
      if (event.key === 'Enter') finish(input.value.trim());
    };
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) finish(null);
    });
    backdrop.querySelector('[data-choice="cancel"]').addEventListener('click', () => finish(null));
    backdrop.querySelector('[data-choice="ok"]').addEventListener('click', () => finish(input.value.trim()));
    document.addEventListener('keydown', onKey);
    setTimeout(() => {
      input.focus();
      input.select();
    }, 30);
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text));
    toast('Panoya kopyalandı.', 'success');
  } catch {
    const area = document.createElement('textarea');
    area.value = String(text);
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      toast('Panoya kopyalandı.', 'success');
    } catch {
      toast('Kopyalanamadı.', 'error');
    }
    area.remove();
  }
}

/* ---------- Popover ---------- */

function showPopover(anchor, items, { width = 260, align = 'start' } = {}) {
  document.querySelectorAll('.popover-layer').forEach((node) => node.remove());
  const rect = anchor.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'popover-layer';
  const html = items
    .map((item, index) => {
      if (item.separator) return '<div class="popover-sep"></div>';
      return `<button class="popover-item ${item.active ? 'active' : ''} ${item.danger ? 'danger' : ''}" type="button" data-item="${index}">
        <span class="popover-ic">${icon(item.icon || 'chevronRight', 16)}</span>
        <span class="popover-copy"><strong>${escapeHtml(item.label)}</strong>${item.hint ? `<small>${escapeHtml(item.hint)}</small>` : ''}</span>
        ${item.active ? `<span class="popover-check">${icon('check', 15)}</span>` : ''}
      </button>`;
    })
    .join('');
  layer.innerHTML = `<div class="popover-backdrop"></div><div class="popover glass" style="width:${width}px">${html}</div>`;
  document.body.appendChild(layer);
  const menu = layer.querySelector('.popover');
  const top = Math.min(rect.bottom + 8, window.innerHeight - 16 - Math.min(items.length * 48 + 20, 420));
  let left = align === 'end' ? rect.right - width : rect.left;
  left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
  menu.style.left = `${left}px`;
  menu.style.top = `${Math.max(12, top)}px`;
  const close = () => {
    layer.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  layer.querySelector('.popover-backdrop').addEventListener('click', close);
  layer.addEventListener('click', (event) => {
    const button = event.target.closest('[data-item]');
    if (!button) return;
    const item = items[Number(button.dataset.item)];
    close();
    if (item && item.onSelect) item.onSelect();
  });
  document.addEventListener('keydown', onKey, true);
}

/* ---------- Appearance ---------- */

function applyAppearance({ rerenderBrand = true } = {}) {
  const settings = state.settings;
  if (!settings) return;
  const html = document.documentElement;
  const theme = settings.theme || {};
  const resolved = resolvedTheme();
  html.dataset.theme = resolved;
  html.dataset.wallpaper = theme.wallpaper || 'aurora';
  html.dataset.density = theme.density || 'comfortable';
  html.dataset.platform = state.platform;
  document.body.dataset.platform = state.platform;
  const accent = theme.accent || '#8b9dff';
  const accent2 = theme.accent2 || '#69e2d0';
  const glass = Math.max(20, Math.min(92, Number(theme.glass) || 62));
  html.style.setProperty('--accent', accent);
  html.style.setProperty('--accent-2', accent2);
  html.style.setProperty('--on-accent', accentContrast(accent));
  html.style.setProperty('--glass-alpha', (0.12 + (glass / 100) * 0.46).toFixed(3));
  html.style.setProperty('--glass-blur', `${Math.round(6 + glass * 0.33)}px`);
  html.style.setProperty('--radius', `${Math.max(8, Math.min(32, Number(theme.radius) || 20))}px`);
  html.style.setProperty('--font-scale', String(Math.max(0.85, Math.min(1.2, Number(theme.fontScale) || 1))));
  if (theme.wallpaper === 'custom' && settings.customWallpaperDataUrl) {
    html.style.setProperty('--wallpaper-image', `url("${settings.customWallpaperDataUrl}")`);
  } else {
    html.style.removeProperty('--wallpaper-image');
  }
  const appName = settings.appName || 'XShezz Mail';
  document.title = appName;
  if (rerenderBrand) {
    $('#brand-name').textContent = appName;
    $('#brand-sub').textContent = state.isDemo ? 'DEMO ÖNİZLEME' : 'AÇIK KAYNAK E-POSTA';
    $('#brand-logo').innerHTML = currentLogo(34);
    const splash = $('#splash-logo');
    if (splash) splash.innerHTML = currentLogo(86);
    const sideVersion = $('#side-version');
    if (sideVersion) sideVersion.textContent = 'v' + (state.boot?.version || '1.0.0');
    const toggle = $('#theme-toggle');
    if (toggle) {
      toggle.innerHTML = resolved === 'dark' ? icon('sun', 18) : icon('moon', 18);
      toggle.title = `Tema: ${resolved === 'dark' ? 'Koyu' : 'Aydınlık'} — değiştir`;
    }
  }
  document.body.classList.toggle('sidebar-hidden', state.sidebarHidden);
  document.documentElement.style.colorScheme = resolved;
  renderWindowControls();
}

function scheduleAppearanceSave(patch) {
  state.pendingAppearance = deepMergeLocal(state.pendingAppearance, patch);
  clearTimeout(state.appearanceTimer);
  state.appearanceTimer = setTimeout(async () => {
    const payload = state.pendingAppearance;
    state.pendingAppearance = {};
    if (!payload || !Object.keys(payload).length) return;
    try {
      await invoke(api.settings.update, payload);
    } catch (err) {
      toast('Görünüm ayarları kaydedilemedi: ' + err.message, 'error');
    }
  }, 420);
}

function setThemeMode(mode) {
  state.settings.theme.mode = mode;
  applyAppearance();
  scheduleAppearanceSave({ theme: { mode } });
  syncAppearanceControls();
}

function cycleTheme() {
  const current = state.settings.theme.mode || 'dark';
  const next = current === 'dark' ? 'light' : current === 'light' ? 'system' : 'dark';
  setThemeMode(next);
  if (state.settingsOpen && state.settingsTab === 'appearance') syncAppearanceControls();
}

function renderWindowControls() {
  const controls = $('#window-controls');
  if (!controls) return;
  controls.innerHTML = `
    <button class="win-btn" type="button" title="Küçült" data-act="win-minimize">${icon('minimize', 16)}</button>
    <button class="win-btn" id="win-maximize" type="button" title="${state.maxWindow ? 'Geri yükle' : 'Büyüt'}" data-act="win-maximize">${icon(state.maxWindow ? 'restore' : 'maximize', 14)}</button>
    <button class="win-btn win-close" type="button" title="Kapat" data-act="win-close">${icon('x', 16)}</button>`;
}

function setupStaticIcons() {
  const map = {
    'search-icon': ['search', 16],
    'search-clear': ['x', 14],
    'sidebar-toggle': ['layers', 18],
    'compose-plus': ['plus', 18],
    'add-account-icon': ['plus', 15],
    'refresh-icon': ['refresh', 17],
    'folder-menu-icon': ['more', 18],
    'ai-quick-icon': ['sparkles', 16],
    'footer-ai-icon': ['sparkles', 18],
    'footer-settings-icon': ['settings', 18],
    'ai-orb': ['sparkles', 18],
    'ai-settings-icon': ['settings', 16],
    'close-ai-icon': ['x', 17],
    'ai-send-icon': ['send', 17],
    'ai-command-icon': ['zap', 17]
  };
  for (const [id, [name, size]] of Object.entries(map)) {
    const node = document.getElementById(id);
    if (node) node.innerHTML = icon(name, size);
  }
  renderWindowControls();
  $('#brand-logo').innerHTML = currentLogo(34);
  $('#splash-logo').innerHTML = currentLogo(86);
  $('#brand-name').textContent = 'XShezz Mail';
}

function hydrateBoot(boot) {
  state.boot = boot;
  state.settings = boot.state.settings;
  state.profiles = boot.state.profiles;
  state.accounts = boot.state.accounts;
  state.activeProfileId = boot.state.activeProfileId;
  state.secretFlags = boot.state.secretFlags || {};
  state.secureStorage = boot.state.secureStorage !== false;
  state.providers = boot.providers || [];
  state.providersById = Object.fromEntries(state.providers.map((provider) => [provider.id, provider]));
  state.aiStatus = boot.ai;
  state.update = boot.updates;
  state.web = boot.web;
  state.isDemo = Boolean(boot.isDemo);
  state.platform = boot.platform || (isMac ? 'darwin' : 'win32');
  const accounts = profileAccounts();
  const storedAccount = localStorage.getItem('xs.account.' + state.activeProfileId);
  state.activeAccountId = accounts.find((a) => a.id === storedAccount)?.id || accounts[0]?.id || null;
  state.folderPath = state.activeAccountId ? localStorage.getItem('xs.folder.' + state.activeAccountId) : null;
  if (!state.settings.ai.shareEmailContext) state.ai.contextEnabled = false;
  if (state.isDemo) state.sidebarHidden = false;
}

function applyPublicState(publicState, { preserveAccount = true } = {}) {
  if (!publicState) return;
  const previousAccount = state.activeAccountId;
  state.settings = publicState.settings || state.settings;
  state.profiles = publicState.profiles || state.profiles;
  state.accounts = publicState.accounts || state.accounts;
  state.activeProfileId = publicState.activeProfileId || state.activeProfileId;
  state.secretFlags = publicState.secretFlags || state.secretFlags;
  state.secureStorage = publicState.secureStorage !== false;
  const accounts = profileAccounts();
  if (preserveAccount && accounts.some((a) => a.id === previousAccount)) {
    state.activeAccountId = previousAccount;
  } else {
    const stored = localStorage.getItem('xs.account.' + state.activeProfileId);
    state.activeAccountId = accounts.find((a) => a.id === stored)?.id || accounts[0]?.id || null;
  }
  applyAppearance();
}

function setFolder(folder, { persist = true } = {}) {
  state.folderPath = folder?.path || null;
  state.folderKind = folder?.kind || 'inbox';
  if (persist && state.activeAccountId && folder?.path) {
    localStorage.setItem('xs.folder.' + state.activeAccountId, folder.path);
  }
}

function findFolderByKind(kind) {
  return state.folders.find((folder) => folder.kind === kind) || null;
}

async function loadFolders({ quiet = false } = {}) {
  const account = activeAccount();
  if (!account) {
    state.folders = [];
    state.foldersLoading = false;
    renderSidebar();
    renderList();
    return [];
  }
  const token = ++state.folderToken;
  const accountId = account.id;
  if (!quiet) {
    state.foldersLoading = true;
    state.foldersError = '';
    renderSidebar();
    renderList();
  }
  try {
    const folders = await invoke(api.mail.folders, accountId);
    if (token !== state.folderToken || state.activeAccountId !== accountId) return state.folders;
    state.folders = folders;
    state.foldersLoading = false;
    const inbox = folders.find((f) => f.kind === 'inbox');
    state.accountUnread[accountId] = inbox?.unseen || 0;
    const stored = state.folderPath;
    const exists = folders.find((f) => f.path === stored);
    if (!exists) {
      const target = inbox || folders[0] || null;
      setFolder(target);
      state.currentMessage = null;
      state.activeUid = null;
    } else {
      setFolder(exists, { persist: false });
    }
    renderSidebar();
    renderList();
    return folders;
  } catch (err) {
    if (token !== state.folderToken) return [];
    state.foldersLoading = false;
    state.foldersError = err.message;
    renderSidebar();
    renderList();
    if (!quiet) toast('Klasörler yüklenemedi: ' + err.message, 'error');
    return [];
  }
}

async function loadMessages({ quiet = false } = {}) {
  const account = activeAccount();
  const folder = currentFolder();
  if (!account || !folder) {
    state.messages = [];
    state.messagesLoading = false;
    renderList();
    renderReader();
    return;
  }
  const token = ++state.listToken;
  const accountId = account.id;
  const folderPath = folder.path;
  state.messagesLoading = true;
  state.messagesError = '';
  if (!quiet) renderList();
  else updateListSpinner();
  try {
    const result = await invoke(api.mail.list, { accountId, folder: folderPath, limit: 80 });
    if (token !== state.listToken || state.activeAccountId !== accountId || state.folderPath !== folderPath) return;
    state.messages = result.messages || [];
    state.messagesTotal = result.total || state.messages.length;
    state.messagesOffline = Boolean(result.offline);
    state.messagesUpdatedAt = new Date();
    state.messagesLoading = false;
    const selected = new Set(state.selectedUids);
    for (const uid of [...selected]) {
      if (!state.messages.some((m) => String(m.uid) === String(uid))) selected.delete(uid);
    }
    state.selectedUids = selected;
    state.folderKind = folder.kind;
    renderList();
    renderSidebar();
    if (result.warning && !quiet) toast(result.warning, 'warning');
  } catch (err) {
    if (token !== state.listToken) return;
    state.messagesLoading = false;
    state.messagesError = err.message;
    renderList();
    if (!quiet || !state.messages.length) toast('E-postalar yüklenemedi: ' + err.message, 'error');
  }
}

async function refreshFoldersQuiet() {
  await loadFolders({ quiet: true });
  renderSidebar();
  renderList();
}

async function refreshAfterChange({ reloadMessages = true } = {}) {
  await refreshFoldersQuiet();
  if (reloadMessages) await loadMessages({ quiet: true });
  renderSidebar();
  renderList();
}

async function selectAccount(accountId) {
  if (!accountId) return;
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) return;
  if (state.activeAccountId === accountId && state.folders.length) return;
  localStorage.setItem('xs.account.' + state.activeProfileId, accountId);
  state.activeAccountId = accountId;
  state.folders = [];
  state.folderPath = localStorage.getItem('xs.folder.' + accountId) || null;
  state.folderKind = 'inbox';
  state.messages = [];
  state.messagesError = '';
  state.selectedUids.clear();
  state.selectionMode = false;
  state.currentMessage = null;
  state.activeUid = null;
  state.search = '';
  const search = $('#global-search');
  if (search) search.value = '';
  renderAll();
  await loadFolders();
  if (state.folderPath) await loadMessages();
}

async function selectFolder(path) {
  const folder = state.folders.find((f) => f.path === path);
  if (!folder) return;
  if (state.folderPath === path) return;
  setFolder(folder);
  state.currentMessage = null;
  state.activeUid = null;
  state.selectedUids.clear();
  state.selectionMode = false;
  state.filter = 'all';
  state.messages = [];
  state.messageError = '';
  renderAll();
  await loadMessages();
}

function selectProfile(profileId) {
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) return;
  state.activeProfileId = profileId;
  const accounts = profileAccounts(profileId);
  const stored = localStorage.getItem('xs.account.' + profileId);
  state.activeAccountId = accounts.find((a) => a.id === stored)?.id || accounts[0]?.id || null;
  state.folders = [];
  state.folderPath = state.activeAccountId ? localStorage.getItem('xs.folder.' + state.activeAccountId) : null;
  state.messages = [];
  state.currentMessage = null;
  state.activeUid = null;
  state.selectionMode = false;
  state.selectedUids.clear();
  renderAll();
}

async function switchProfile(profileId) {
  try {
    const result = await invoke(api.profiles.switch, profileId);
    applyPublicState(result.state);
    selectProfile(profileId);
    if (state.activeAccountId) {
      await loadFolders();
      await loadMessages();
    }
    toast(`Profil: ${activeProfile()?.name || ''}`, 'success', 2200);
  } catch (err) {
    toast('Profil değiştirilemedi: ' + err.message, 'error');
  }
}

function renderAll() {
  applyAppearance({ rerenderBrand: true });
  renderSidebar();
  renderList();
  renderReader();
  renderAIStatus();
  renderUpdateBanner();
}

function renderChrome() {
  applyAppearance({ rerenderBrand: true });
  renderSidebar();
}

function renderSidebar() {
  const profile = activeProfile();
  const profileCard = $('#profile-card');
  if (profileCard) {
    if (!profile) {
      profileCard.innerHTML = '<div class="side-empty">Profil bulunamadı.</div>';
    } else {
      const accounts = profileAccounts();
      profileCard.innerHTML = `
        <button class="profile-button" type="button" data-act="profile-menu">
          <span class="profile-avatar" style="--pcolor:${escapeAttr(profile.color || '#8b9dff')}">${escapeHtml(profile.emoji || '✨')}</span>
          <span class="profile-copy">
            <strong>${escapeHtml(profile.name)}</strong>
            <small>${accounts.length} hesap · Uygulama profili</small>
          </span>
          <span class="profile-chevron">${icon('chevronDown', 15)}</span>
        </button>`;
    }
  }

  const accountsNav = $('#accounts-nav');
  if (accountsNav) {
    const accounts = profileAccounts();
    if (!accounts.length) {
      accountsNav.innerHTML = `
        <div class="side-empty">
          <span class="side-empty-icon">${icon('at', 20)}</span>
          <p>Henüz hesap yok. Gmail, Outlook veya yerel XShezz kimliğinizi bağlayın.</p>
          <button class="side-link" type="button" data-act="add-account">${icon('plus', 14)} Hesap ekle</button>
        </div>`;
    } else {
      accountsNav.innerHTML = accounts
        .map((account) => {
          const active = account.id === state.activeAccountId;
          const unread = active ? state.folders.find((f) => f.kind === 'inbox')?.unseen || 0 : state.accountUnread[account.id] || 0;
          const provider = providerOf(account);
          return `
            <button class="account-row ${active ? 'active' : ''}" type="button" data-act="select-account" data-id="${escapeAttr(account.id)}">
              <span class="account-avatar" style="--acolor:${escapeAttr(account.color || '#8b9dff')}">${escapeHtml(initials(account.name, account.email).slice(0, 1))}</span>
              <span class="account-copy">
                <strong>${escapeHtml(account.name || account.email)}</strong>
                <small>${escapeHtml(account.email)}</small>
              </span>
              ${account.local ? '<span class="local-chip">YEREL</span>' : ''}
              ${unread ? `<span class="count-badge">${unread > 99 ? '99+' : unread}</span>` : `<span class="provider-mini" style="background:${escapeAttr(provider.color || '#8b9dff')}"></span>`}
            </button>`;
        })
        .join('') +
        `<button class="add-inline" type="button" data-act="add-account">${icon('plus', 14)} Hesap ekle</button>`;
    }
  }

  const foldersNav = $('#folders-nav');
  const status = $('#folders-status');
  if (status) {
    if (state.foldersLoading) status.textContent = 'yükleniyor';
    else if (state.foldersError) status.textContent = 'hata';
    else status.textContent = '';
  }
  if (foldersNav) {
    if (!state.activeAccountId) {
      foldersNav.innerHTML = `<div class="side-hint">${icon('folder', 18)}<span>Bir hesap seçince klasörler burada görünür.</span></div>`;
    } else if (state.foldersLoading && !state.folders.length) {
      foldersNav.innerHTML = Array.from({ length: 5 })
        .map(() => '<div class="side-skeleton"></div>')
        .join('');
    } else if (state.foldersError) {
      foldersNav.innerHTML = `<div class="side-error">${icon('alert', 18)}<p>${escapeHtml(state.foldersError)}</p><button class="side-link" type="button" data-act="refresh">Yeniden dene</button></div>`;
    } else if (!state.folders.length) {
      foldersNav.innerHTML = '<div class="side-hint">Klasör bulunamadı.</div>';
    } else {
      foldersNav.innerHTML = state.folders
        .map((folder) => {
          const active = folder.path === state.folderPath;
          const showCount = folder.unseen > 0;
          return `
            <button class="folder-row ${active ? 'active' : ''}" type="button" data-act="select-folder" data-path="${escapeAttr(encodeURIComponent(folder.path))}">
              <span class="folder-icon">${icon(folderIconName(folder), 17)}</span>
              <span class="folder-name">${escapeHtml(folderDisplayName(folder))}</span>
              ${folder.kind === 'spam' && showCount ? '<span class="spam-pip"></span>' : ''}
              ${showCount ? `<span class="count-badge">${folder.unseen > 99 ? '99+' : folder.unseen}</span>` : ''}
            </button>`;
        })
        .join('');
    }
  }

  const aiLabel = $('#ai-provider-label');
  if (aiLabel) {
    aiLabel.textContent = state.aiStatus?.label || 'Yerleşik';
    aiLabel.title = state.aiStatus?.model ? `Model: ${state.aiStatus.model}` : '';
  }
  const dot = $('#update-status-dot');
  if (dot) {
    dot.className = 'status-dot ' + (state.update?.status === 'available' ? 'accent' : '');
    dot.title = state.update?.status === 'available' ? 'Yeni güncelleme hazır' : '';
  }
}

function mailSkeleton() {
  return Array.from({ length: 6 })
    .map(
      () => `<div class="mail-skeleton">
        <span class="skel-avatar skeleton"></span>
        <div class="skel-copy"><span class="skeleton skel-a"></span><span class="skeleton skel-b"></span><span class="skeleton skel-c"></span></div>
      </div>`
    )
    .join('');
}

function renderList() {
  const account = activeAccount();
  const folder = currentFolder();
  const crumb = $('#account-crumb');
  const title = $('#folder-title');
  const tools = $('#list-tools');
  const bulk = $('#bulk-bar');
  const list = $('#mail-list');
  const footer = $('#list-footer');
  const refresh = $('#refresh-btn');
  if (!list) return;

  if (refresh) refresh.classList.toggle('spinning', state.messagesLoading);

  if (!account) {
    if (crumb) crumb.textContent = 'BAŞLANGIÇ';
    if (title) title.textContent = 'XShezz Mail';
    if (tools) tools.innerHTML = '';
    if (bulk) bulk.classList.add('hidden');
    list.innerHTML = `
      <div class="list-welcome">
        <div class="list-welcome-logo">${currentLogo(58)}</div>
        <span class="eyebrow">AÇIK KAYNAK · YEREL · GİZLİ</span>
        <h2>E-postanız,<br>sizin kurallarınızla.</h2>
        <p>Gmail, Outlook, Yandex ve diğer IMAP sağlayıcılarını tek bir camsı panelde yönetin. Yerel <strong>@mail.xshezz.com</strong> kimliğiyle cihazınızda e-posta oluşturun.</p>
        <button class="btn primary wide" type="button" data-act="add-account">${icon('plus', 16)} Hesap bağla</button>
        <button class="btn ghost wide" type="button" data-act="add-local-account">${icon('at', 16)} Yerel XShezz kimliği</button>
        <div class="welcome-provider-line">Gmail · Outlook · Yandex · iCloud · Yahoo · Proton · IMAP</div>
      </div>`;
    if (footer) footer.innerHTML = '';
    const empty = $('#list-empty');
    if (empty) empty.classList.add('hidden');
    return;
  }

  if (crumb) {
    const provider = providerOf(account);
    crumb.innerHTML = `<span>${escapeHtml(provider.label || 'E-POSTA')}</span><span class="crumb-sep">/</span><span>${escapeHtml(account.email)}</span>${state.messagesOffline ? `<span class="offline-chip">${icon('wifiOff', 12)} önbellek</span>` : ''}`;
  }
  if (title) title.textContent = folderDisplayName(folder);

  const filtered = visibleMessages();
  const counts = {
    all: state.messages.length,
    unread: state.messages.filter((m) => !m.seen).length,
    flagged: state.messages.filter((m) => m.flagged).length
  };
  if (tools) {
    tools.innerHTML = `
      <div class="filter-chips" role="tablist">
        <button class="chip ${state.filter === 'all' ? 'active' : ''}" type="button" data-act="set-filter" data-filter="all">Tümü <span>${counts.all}</span></button>
        <button class="chip ${state.filter === 'unread' ? 'active' : ''}" type="button" data-act="set-filter" data-filter="unread">Okunmamış <span>${counts.unread}</span></button>
        <button class="chip ${state.filter === 'flagged' ? 'active' : ''}" type="button" data-act="set-filter" data-filter="flagged">Yıldızlı <span>${counts.flagged}</span></button>
      </div>
      <button class="select-toggle ${state.selectionMode ? 'active' : ''}" type="button" data-act="toggle-select-mode">${icon(state.selectionMode ? 'x' : 'checkCircle', 14)} ${state.selectionMode ? 'Vazgeç' : 'Seç'}</button>`;
  }
  if (bulk) {
    if (!state.selectionMode) {
      bulk.classList.add('hidden');
    } else {
      bulk.classList.remove('hidden');
      bulk.innerHTML = `
        <span class="bulk-count">${state.selectedUids.size ? state.selectedUids.size + ' seçildi' : 'E-posta seçin'}</span>
        <button class="bulk-link" type="button" data-act="select-all-visible">Tümünü seç</button>
        <span class="bulk-spacer"></span>
        <button class="icon-btn small" type="button" title="Okundu işaretle" data-act="bulk-read" ${state.selectedUids.size ? '' : 'disabled'}>${icon('check', 16)}</button>
        <button class="icon-btn small" type="button" title="Okunmadı işaretle" data-act="bulk-unread" ${state.selectedUids.size ? '' : 'disabled'}>${icon('mail', 16)}</button>
        <button class="icon-btn small" type="button" title="Arşivle" data-act="bulk-archive" ${state.selectedUids.size ? '' : 'disabled'}>${icon('archive', 16)}</button>
        <button class="icon-btn small" type="button" title="Gereksiz" data-act="bulk-spam" ${state.selectedUids.size ? '' : 'disabled'}>${icon('shield', 16)}</button>
        <button class="icon-btn small danger" type="button" title="Çöp kutusuna taşı" data-act="bulk-trash" ${state.selectedUids.size ? '' : 'disabled'}>${icon('trash', 16)}</button>`;
    }
  }

  if (state.messagesLoading && !state.messages.length) {
    list.innerHTML = mailSkeleton();
  } else if (state.messagesError && !state.messages.length) {
    list.innerHTML = `
      <div class="list-state">
        <div class="list-state-icon error">${icon('alert', 26)}</div>
        <h3>E-postalar yüklenemedi</h3>
        <p>${escapeHtml(state.messagesError)}</p>
        <button class="btn ghost" type="button" data-act="refresh">${icon('refresh', 15)} Yeniden dene</button>
      </div>`;
  } else if (!filtered.length) {
    const message = state.search
      ? `“${escapeHtml(state.search)}” için sonuç bulunamadı.`
      : state.filter === 'unread'
        ? 'Okunmamış e-posta yok. Gelen kutunuz tertemiz.'
        : state.filter === 'flagged'
          ? 'Yıldızlı e-posta yok. Önemli mesajları yıldızlayın.'
          : 'Bu klasör şimdilik boş.';
    list.innerHTML = `
      <div class="list-state">
        <div class="list-state-icon">${icon(state.search ? 'search' : 'inbox', 26)}</div>
        <h3>${state.search ? 'Sonuç yok' : 'Sakin bir klasör'}</h3>
        <p>${message}</p>
        ${state.messagesLoading ? '<span class="mini-loader"></span>' : ''}
      </div>`;
  } else {
    list.innerHTML = filtered
      .map((message) => {
        const active = String(message.uid) === String(state.activeUid);
        const selected = state.selectedUids.has(String(message.uid));
        const from = senderOf(message);
        const secondary = senderAddress(message);
        const preview = message.preview || message.subject || secondary;
        return `
          <div class="mail-row ${message.seen ? '' : 'unread'} ${active ? 'current' : ''} ${selected ? 'selected' : ''}" data-uid="${escapeAttr(message.uid)}" role="option" aria-selected="${active}" tabindex="0">
            <div class="row-leading">
              ${state.selectionMode
                ? `<button class="select-box ${selected ? 'checked' : ''}" type="button" data-row-act="select" data-uid="${escapeAttr(message.uid)}" aria-label="Seç">${selected ? icon('check', 12) : ''}</button>`
                : `<span class="unread-dot ${message.seen ? 'read' : ''}"></span>`}
              ${avatarHtml(from + secondary, from, secondary, 'md')}
            </div>
            <div class="row-main">
              <div class="row-top">
                <span class="row-sender">${escapeHtml(from)}</span>
                <span class="row-meta">
                  ${message.hasAttachments ? `<span class="row-clip">${icon('paperclip', 13)}</span>` : ''}
                  <button class="row-star ${message.flagged ? 'flagged' : ''}" type="button" title="${message.flagged ? 'Yıldızı kaldır' : 'Yıldızla'}" data-row-act="star" data-uid="${escapeAttr(message.uid)}">${icon(message.flagged ? 'starFilled' : 'star', 14)}</button>
                  <time>${escapeHtml(formatDate(message.date))}</time>
                </span>
              </div>
              <div class="row-subject">${escapeHtml(message.subject || '(Konu yok)')}</div>
              <div class="row-preview">${escapeHtml(oneline(preview, 130))}</div>
            </div>
          </div>`;
      })
      .join('');
  }

  if (footer) {
    if (state.messagesLoading && state.messages.length) {
      footer.innerHTML = `<span class="footer-loading"><span class="mini-loader"></span> Güncelleniyor…</span><span>${state.messagesTotal} ileti</span>`;
    } else if (state.messages.length) {
      const updated = state.messagesUpdatedAt
        ? state.messagesUpdatedAt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
        : '';
      footer.innerHTML = `<span>${filtered.length === state.messages.length ? `${state.messagesTotal} ileti` : `${filtered.length} / ${state.messagesTotal} ileti`}</span><span class="footer-right">${state.messagesOffline ? `${icon('wifiOff', 12)} Çevrimdışı önbellek · ` : ''}${updated ? 'Güncellendi ' + updated : ''}</span>`;
    } else {
      footer.innerHTML = '';
    }
  }
  const empty = $('#list-empty');
  if (empty) empty.classList.add('hidden');
}

function oneline(text, max = 130) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? value.slice(0, max - 1) + '…' : value;
}

function readerSkeleton() {
  return `<div class="reader-skeleton">
    <div class="skeleton skel-title"></div>
    <div class="skel-sender"><span class="skeleton skel-avatar"></span><div><span class="skeleton skel-line short"></span><span class="skeleton skel-line tiny"></span></div></div>
    <div class="skeleton skel-body"></div>
    <div class="skeleton skel-body short"></div>
    <div class="skeleton skel-body"></div>
  </div>`;
}

function readerWelcome(account) {
  if (!account) {
    return `
      <div class="welcome-screen">
        <div class="welcome-glow"></div>
        <div class="welcome-logo">${currentLogo(78)}</div>
        <span class="eyebrow">AÇIK KAYNAK · YEREL ÖNCELİKLİ</span>
        <h1>E-postalarınız,<br><span class="gradient-text">tek bir cam panelde.</span></h1>
        <p class="welcome-lead">Gmail, Outlook, Yandex ve daha fazlasını bağlayın. Yerel <strong>@mail.xshezz.com</strong> kimliğinizle cihazınızdan e-posta oluşturun. Tüm profiller, temalar ve hesaplar size ait.</p>
        <div class="welcome-actions">
          <button class="btn primary" type="button" data-act="add-account">${icon('plus', 16)} Hesap bağla</button>
          <button class="btn glass-btn" type="button" data-act="add-local-account">${icon('at', 16)} Yerel kimlik oluştur</button>
          <button class="btn ghost" type="button" data-act="open-settings" data-tab="appearance">${icon('palette', 16)} Temayı keşfet</button>
        </div>
        <div class="welcome-providers">${(state.providers || [])
          .filter((p) => !['custom'].includes(p.id))
          .slice(0, 8)
          .map((p) => `<span class="provider-pill" style="--pcolor:${escapeAttr(p.color || '#8b9dff')}"><i></i>${escapeHtml(p.label)}</span>`)
          .join('')}</div>
        <div class="welcome-features">
          <div class="feature-tile"><span>${icon('sparkles', 19)}</span><strong>AI asistan</strong><p>Özetleyin, yanıt taslağı yazın, gelen kutunuzu doğal dille yönetin.</p></div>
          <div class="feature-tile"><span>${icon('users', 19)}</span><strong>Çoklu profil</strong><p>İş ve kişisel hayatınızı ayrı profillerde, ayrı hesaplarla düzenleyin.</p></div>
          <div class="feature-tile"><span>${icon('palette', 19)}</span><strong>Size özel</strong><p>Camsı yoğunluk, vurgu rengi, duvar kağıdı ve simge — hepsi ayarlanabilir.</p></div>
        </div>
        <div class="welcome-footnote">${icon('lock', 13)} Parolalar işletim sisteminizin şifreli kasasında saklanır.</div>
      </div>`;
  }
  const shortcuts = isMac ? ['⌘ N', '⌘ K', '⌘ ,'] : ['Ctrl N', 'Ctrl K', 'Ctrl ,'];
  return `
    <div class="reader-placeholder">
      <div class="placeholder-orb"></div>
      <div class="placeholder-logo">${currentLogo(58)}</div>
      <h2>Okumaya hazır.</h2>
      <p>Soldan bir e-posta seçin. ${state.isDemo ? 'Bu, uygulamanın demo önizlemesidir.' : 'Gelen kutunuz sessizce sizi bekliyor.'}</p>
      <div class="shortcut-grid">
        <div><kbd>${shortcuts[0]}</kbd><span>Yeni e-posta</span></div>
        <div><kbd>${shortcuts[1]}</kbd><span>Ara</span></div>
        <div><kbd>${shortcuts[2]}</kbd><span>Ayarlar</span></div>
      </div>
      <button class="btn glass-btn" type="button" data-act="open-ai">${icon('sparkles', 16)} AI asistanı aç</button>
      <p class="placeholder-hint">${icon('lock', 12)} Bağlantılar ve uzak görseller sizin izninizle yüklenir.</p>
    </div>`;
}

function extractEmailBody(html) {
  try {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    doc.querySelectorAll('script, iframe, object, embed, link, meta, title, base').forEach((node) => node.remove());
    return doc.body ? doc.body.innerHTML : String(html || '');
  } catch {
    return String(html || '');
  }
}

function buildFrameDocument(message) {
  const accent = state.settings?.theme?.accent || '#8b9dff';
  const body = extractEmailBody(message.html || `<p>${escapeHtml(message.text || '')}</p>`);
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><base target="_blank">
<style>
  :root{color-scheme:light}
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:#ffffff;color:#1b2236;}
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,Arial,sans-serif;font-size:15px;line-height:1.65;padding:26px 30px 40px;overflow-wrap:break-word;}
  img{max-width:100%!important;height:auto!important;border-radius:4px;}
  table{max-width:100%!important;border-collapse:collapse;}
  a{color:${accent};text-decoration:underline;text-underline-offset:2px;}
  blockquote{margin-left:0;padding-left:16px;border-left:3px solid #dde3f0;color:#58627d;}
  pre{white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;background:#f4f6fb;padding:12px;border-radius:8px;}
  h1,h2,h3{line-height:1.25;color:#141a2c;}
  hr{border:none;border-top:1px solid #e6eaf3;margin:22px 0;}
  [data-blocked-src]{opacity:.35}
</style></head>
<body>${body}</body></html>`;
}

function mountMessageFrame() {
  const frame = $('#mail-frame');
  const message = state.currentMessage;
  if (!frame || !message) return;
  requestAnimationFrame(() => {
    try {
      frame.srcdoc = buildFrameDocument(message);
    } catch {
      frame.srcdoc = '<p style="font-family:sans-serif;padding:24px">E-posta içeriği görüntülenemiyor.</p>';
    }
  });
}

function renderReader() {
  const reader = $('#reader');
  if (!reader) return;
  const account = activeAccount();
  if (!account) {
    reader.innerHTML = readerWelcome(null);
    return;
  }
  if (state.messageLoading) {
    reader.innerHTML = readerSkeleton();
    return;
  }
  if (state.messageError) {
    reader.innerHTML = `
      <div class="reader-error">
        <div class="list-state-icon error">${icon('alert', 28)}</div>
        <h2>E-posta açılamadı</h2>
        <p>${escapeHtml(state.messageError)}</p>
        <div class="reader-error-actions">
          <button class="btn ghost" type="button" data-act="retry-message">${icon('refresh', 15)} Yeniden dene</button>
          <button class="btn ghost" type="button" data-act="close-message">Kapat</button>
        </div>
      </div>`;
    return;
  }
  const message = state.currentMessage;
  if (!message) {
    reader.innerHTML = readerWelcome(account);
    return;
  }
  const folder = currentFolder();
  const attachments = (message.attachments || []).filter((att) => att.contentDisposition !== 'inline');
  const to = addressListText(message.to) || account.email;
  const fromAddress = senderAddress(message);
  const showRestore = ['spam', 'trash'].includes(folder?.kind);
  const seenButton = message.seen
    ? `<button class="reader-action" type="button" title="Okunmadı olarak işaretle" data-act="mark-unread">${icon('mail', 16)}<span>Okunmadı</span></button>`
    : `<button class="reader-action" type="button" title="Okundu olarak işaretle" data-act="mark-read">${icon('checkCircle', 16)}<span>Okundu</span></button>`;
  reader.innerHTML = `
    <div class="reader-doc">
      <div class="reader-topbar">
        <div class="reader-badges">
          <span class="folder-pill">${icon(folderIconName(folder), 13)} ${escapeHtml(folderDisplayName(folder))}</span>
          ${message.local ? '<span class="soft-badge">Yerel</span>' : ''}
          ${message.offline ? '<span class="offline-chip">Önbellek</span>' : ''}
        </div>
        <div class="reader-top-actions">
          <button class="icon-btn ${message.flagged ? 'is-starred' : ''}" type="button" title="${message.flagged ? 'Yıldızı kaldır' : 'Yıldızla'}" data-act="toggle-star">${icon(message.flagged ? 'starFilled' : 'star', 17)}</button>
          <button class="icon-btn" type="button" title="Yanıtla" data-act="reply">${icon('reply', 17)}</button>
          <button class="icon-btn" type="button" title="İlet" data-act="forward">${icon('forward', 17)}</button>
          <span class="tb-sep small-sep"></span>
          <button class="icon-btn" type="button" title="Daha fazla" data-act="message-menu">${icon('more', 18)}</button>
        </div>
      </div>

      <div class="message-head">
        <h1 class="message-subject">${escapeHtml(message.subject || '(Konu yok)')}</h1>
        <div class="message-sender-row">
          ${avatarHtml(fromAddress, senderOf(message), fromAddress, 'lg')}
          <div class="message-sender-copy">
            <div class="sender-name-line"><strong>${escapeHtml(senderOf(message))}</strong><span class="sender-address">&lt;${escapeHtml(fromAddress)}&gt;</span></div>
            <div class="sender-recipient">Kime: ${escapeHtml(to)}</div>
            <div class="sender-mobile-date">${escapeHtml(formatFullDate(message.date))}</div>
          </div>
          <div class="message-date">${escapeHtml(formatFullDate(message.date))}</div>
        </div>
      </div>

      <div class="message-toolbar">
        <button class="reader-action primary-soft" type="button" data-act="reply">${icon('reply', 16)}<span>Yanıtla</span></button>
        <button class="reader-action" type="button" data-act="forward">${icon('forward', 16)}<span>İlet</span></button>
        <button class="reader-action ai-action" type="button" data-act="ai-summarize">${icon('sparkles', 16)}<span>AI özeti</span></button>
        <span class="toolbar-spacer"></span>
        ${showRestore ? `<button class="reader-action" type="button" data-act="move-inbox">${icon('inbox', 16)}<span>Gelen kutusuna taşı</span></button>` : ''}
        ${seenButton}
        ${!showRestore ? `<button class="reader-action" type="button" data-act="archive" title="Arşivle">${icon('archive', 16)}<span>Arşiv</span></button>` : ''}
        ${!showRestore ? `<button class="reader-action" type="button" data-act="spam" title="Gereksiz">${icon('shield', 16)}<span>Gereksiz</span></button>` : ''}
        <button class="reader-action danger-hover" type="button" data-act="trash" title="Çöp kutusuna taşı">${icon('trash', 16)}<span>Sil</span></button>
      </div>

      ${message.blockedImages || (state.settings?.privacy?.loadRemoteImages === false && /https?:\/\//.test(message.html || '')) ? `
        <div class="privacy-bar">
          <span>${icon('eyeOff', 15)} Gizlilik için uzak görseller engellendi.</span>
          <button class="text-btn" type="button" data-act="show-images">Görselleri göster</button>
        </div>` : ''}

      ${attachments.length ? `
        <div class="attachments">
          <div class="attachments-title">${icon('paperclip', 14)} ${attachments.length} ek dosya</div>
          <div class="attachment-list">
            ${attachments
              .map(
                (att, index) => `
              <button class="attachment" type="button" data-act="save-attachment" data-index="${index}" data-name="${escapeAttr(att.filename || 'ek')}" title="Eki kaydet">
                <span class="attachment-icon">${icon('file', 18)}</span>
                <span class="attachment-copy"><strong>${escapeHtml(att.filename || 'ek')}</strong><small>${escapeHtml(formatBytes(att.size))}</small></span>
                <span class="attachment-dl">${icon('download', 15)}</span>
              </button>`
              )
              .join('')}
          </div>
        </div>` : ''}

      <div class="mail-frame-shell">
        <iframe id="mail-frame" class="mail-frame" sandbox="allow-same-origin allow-popups" referrerpolicy="no-referrer" title="E-posta gövdesi"></iframe>
      </div>
      <div class="message-footnote">${icon('shield', 12)} XShezz Mail · <span>${escapeHtml(account.email)}</span></div>
    </div>`;
  mountMessageFrame();
}

async function openMessage(uid, { allowImages = false, force = false } = {}) {
  const account = activeAccount();
  const folder = currentFolder();
  if (!account || !folder) return;
  const summary = state.messages.find((m) => String(m.uid) === String(uid));
  if (!force && state.activeUid === String(uid) && state.currentMessage && !allowImages) return;
  if (state.selectionMode) {
    toggleSelect(uid);
    return;
  }
  state.activeUid = String(uid);
  state.showImages = allowImages;
  const cacheKey = `${account.id}:${folder.path}:${uid}:${allowImages ? 'img' : 'noimg'}`;
  if (state.messageCache.has(cacheKey) && !force) {
    state.currentMessage = state.messageCache.get(cacheKey);
    state.messageError = '';
    state.messageLoading = false;
    renderList();
    renderReader();
    if (!state.isDemo && summary && !summary.seen) markMessageRead(summary);
    return;
  }
  const token = ++state.messageToken;
  state.messageLoading = true;
  state.messageError = '';
  state.currentMessage = null;
  renderReader();
  renderList();
  try {
    const message = await invoke(api.mail.message, {
      accountId: account.id,
      folder: folder.path,
      uid,
      allowImages: allowImages || Boolean(state.settings?.privacy?.loadRemoteImages)
    });
    if (token !== state.messageToken || state.activeAccountId !== account.id || state.folderPath !== folder.path) return;
    state.currentMessage = message;
    state.messageLoading = false;
    state.messageCache.set(cacheKey, message);
    if (state.messageCache.size > 30) {
      state.messageCache.delete(state.messageCache.keys().next().value);
    }
    renderList();
    renderReader();
    if (!state.isDemo && !message.seen) markMessageRead(summary || message);
    if (currentFolder()?.kind === 'drafts') {
      openComposeFromMessage(message, 'draft');
    }
  } catch (err) {
    if (token !== state.messageToken) return;
    state.messageLoading = false;
    state.messageError = err.message;
    renderReader();
  }
}

async function markMessageRead(summary) {
  const account = activeAccount();
  const folder = currentFolder();
  if (!account || !folder || !summary) return;
  const uid = String(summary.uid);
  const row = state.messages.find((m) => String(m.uid) === uid);
  if (row) row.seen = true;
  if (state.currentMessage && String(state.currentMessage.uid) === uid) state.currentMessage.seen = true;
  renderList();
  renderReader();
  try {
    await invoke(api.mail.action, { accountId: account.id, folder: folder.path, action: 'read', uids: [uid] });
    await refreshFoldersQuiet();
  } catch {
    /* okundu işaretleme sessizce başarısız olabilir */
  }
}

/* ---------- Updates ---------- */

function renderUpdateBanner() {
  const banner = $('#update-banner');
  if (!banner) return;
  const update = state.update;
  if (!update) {
    banner.classList.add('hidden');
    return;
  }
  const isVisible = ['available', 'downloading', 'ready'].includes(update.status);
  const dismissed = update.status === 'available' && state.updateDismissedVersion === update.latestVersion;
  if (!isVisible || dismissed) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }
  banner.classList.remove('hidden');
  const notesOpen = Boolean(state.updateNotesOpen);
  if (update.status === 'available') {
    banner.innerHTML = `
      <div class="update-orb">${icon('sparkles', 19)}</div>
      <div class="update-body">
        <strong>Yeni güncelleme var!</strong>
        <span>XShezz Mail v${escapeHtml(update.latestVersion)} hazır${update.releaseName ? ' · ' + escapeHtml(oneline(update.releaseName, 70)) : ''}</span>
        ${notesOpen && update.notes ? `<div class="update-notes">${escapeHtml(update.notes).replace(/\n/g, '<br>')}</div>` : ''}
      </div>
      <div class="update-actions">
        <button class="btn primary small-btn" type="button" data-act="update-download">${icon('download', 15)} Hemen İndir</button>
        ${update.notes ? `<button class="btn ghost small-btn" type="button" data-act="update-notes">${notesOpen ? 'Notları gizle' : 'Sürüm notları'}</button>` : ''}
        <button class="icon-btn small" type="button" title="Bu sürüm için gizle" data-act="update-dismiss">${icon('x', 15)}</button>
      </div>`;
  } else if (update.status === 'downloading') {
    const pct = Number(update.progress) || 0;
    banner.innerHTML = `
      <div class="update-orb downloading">${icon('download', 19)}</div>
      <div class="update-body">
        <strong>Yeni güncelleme indiriliyor…</strong>
        <span>v${escapeHtml(update.latestVersion)} · ${formatBytes(update.downloaded)} / ${update.total ? formatBytes(update.total) : 'hesaplanıyor'}</span>
        <div class="update-progress"><span style="width:${Math.max(3, pct)}%"></span></div>
      </div>
      <div class="update-actions">
        <span class="update-percent">%${pct}</span>
        <button class="btn ghost small-btn" type="button" data-act="update-cancel">İptal</button>
      </div>`;
  } else if (update.status === 'ready') {
    banner.innerHTML = `
      <div class="update-orb ready">${icon('checkCircle', 19)}</div>
      <div class="update-body">
        <strong>Güncelleme hazır</strong>
        <span>${escapeHtml(update.message || 'Kurulum başlatılıyor. Hesaplarınız korunacak.')}</span>
      </div>
      <div class="update-actions">
        <button class="btn primary small-btn" type="button" data-act="update-install">${icon('refresh', 15)} Kurulumu aç</button>
      </div>`;
  }
}

function handleUpdateState(update) {
  const previous = state.update;
  state.update = update;
  renderUpdateBanner();
  renderSidebar();
  if (update.status === 'available' && previous?.latestVersion !== update.latestVersion) {
    state.updateDismissedVersion = '';
    toast('Yeni güncelleme var! Ayarlar → Güncellemeler bölümünden de görebilirsiniz.', 'info', 5000);
  }
  if (update.status === 'ready') maybeAutoInstall();
  if (state.settingsOpen && state.settingsTab === 'updates' && previous?.status !== update.status) {
    const statusNode = $('#update-settings-status');
    if (statusNode) {
      statusNode.innerHTML = renderUpdateSettingsStatus();
    }
  }
}

async function downloadUpdate() {
  if (state.update?.status === 'downloading') return;
  if (state.update) {
    state.update = { ...state.update, status: 'downloading', progress: 0 };
    renderUpdateBanner();
  }
  try {
    const result = await invoke(api.updates.download);
    state.update = result;
    renderUpdateBanner();
    renderSidebar();
    if (result.status === 'ready') maybeAutoInstall();
    else if (result.status === 'error') toast(result.message || 'Güncelleme indirilemedi.', 'error', 6000);
  } catch (err) {
    toast('Güncelleme indirilemedi: ' + err.message, 'error', 6000);
    const result = await invoke(api.updates.state).catch(() => null);
    if (result) {
      state.update = result;
      renderUpdateBanner();
    }
  }
}

function maybeAutoInstall() {
  if (state.update?.status !== 'ready' || state.updateInstallTriggered) return;
  state.updateInstallTriggered = true;
  toast('Güncelleme indirildi. Kurulum açılıyor; hesaplarınız korunacak.', 'success', 5000);
  setTimeout(() => {
    invoke(api.updates.install).catch((err) => toast('Kurulum açılamadı: ' + err.message, 'error'));
  }, 900);
}

async function checkForUpdates(manual = true) {
  if (state.update?.status === 'checking') return;
  state.update = { ...(state.update || {}), status: 'checking', manual, message: 'Güncellemeler kontrol ediliyor…' };
  renderUpdateBanner();
  if (state.settingsOpen && state.settingsTab === 'updates') {
    const node = $('#update-settings-status');
    if (node) node.innerHTML = renderUpdateSettingsStatus();
  }
  try {
    const result = await invoke(api.updates.check);
    handleUpdateState(result);
    if (manual && result.status === 'up-to-date') toast(result.message || 'En son sürümü kullanıyorsunuz.', 'success');
    if (manual && result.status === 'error') toast(result.message || 'Güncelleme kontrol edilemedi.', 'error');
    if (state.settingsOpen && state.settingsTab === 'updates') {
      const node = $('#update-settings-status');
      if (node) node.innerHTML = renderUpdateSettingsStatus();
    }
  } catch (err) {
    toast('Güncelleme kontrolü başarısız: ' + err.message, 'error');
  }
}

/* ---------- AI assistant ---------- */

function renderAIStatus() {
  if (!state.aiStatus) return;
  const label = $('#ai-model-label');
  if (label) label.textContent = `${state.aiStatus.label}${state.aiStatus.model ? ' · ' + state.aiStatus.model : ''}`;
  const quickLabel = $('#ai-provider-label');
  if (quickLabel) quickLabel.textContent = state.aiStatus.label || 'Yerleşik';
  const statusDot = $('#ai-status-dot');
  if (statusDot) {
    statusDot.className = 'status-dot ' + (state.aiStatus.provider === 'free' ? '' : 'accent');
    statusDot.title = state.aiStatus.label || '';
  }
  renderAI();
}

function contextPrompt() {
  const message = state.currentMessage;
  if (!message || !state.ai.contextEnabled) return '';
  return [
    'Bağlamdaki e-posta:',
    `Konu: ${message.subject || '(konu yok)'}`,
    `Gönderen: ${senderOf(message)} <${senderAddress(message)}>`,
    `Tarih: ${formatFullDate(message.date)}`,
    'İçerik:',
    oneline(stripHtml(message.html || message.text), 7000)
  ].join('\n');
}

function renderAI() {
  if (!state.aiStatus) return;
  const context = $('#ai-context');
  if (context) {
    const message = state.currentMessage;
    if (message) {
      context.innerHTML = `
        <div class="ai-context-card">
          <span class="ai-context-ic">${icon('mail', 16)}</span>
          <span class="ai-context-copy"><small>BAĞLAM</small><strong>${escapeHtml(oneline(message.subject, 52))}</strong></span>
          <label class="switch mini" title="E-postayı AI bağlamına ekle">
            <input type="checkbox" data-ai-context ${state.ai.contextEnabled ? 'checked' : ''} />
            <span></span>
          </label>
        </div>`;
    } else {
      context.innerHTML = `<div class="ai-context-empty">${icon('info', 14)} Bir e-posta açarsanız yapay zekâ içeriği bağlam olarak kullanabilir.</div>`;
    }
  }
  const quick = $('#ai-quick');
  if (quick) {
    quick.innerHTML = `
      <button class="quick-chip" type="button" data-act="ai-quick" data-quick="summarize" ${state.currentMessage ? '' : 'disabled'}>${icon('zap', 13)} Özetle</button>
      <button class="quick-chip" type="button" data-act="ai-quick" data-quick="reply" ${state.currentMessage ? '' : 'disabled'}>${icon('reply', 13)} Yanıt taslağı</button>
      <button class="quick-chip" type="button" data-act="ai-quick" data-quick="shorter" ${state.ai.chat.some((m) => m.role === 'assistant') ? '' : 'disabled'}>${icon('removeFormat', 13)} Kısalt</button>
      <button class="quick-chip" type="button" data-act="ai-quick" data-quick="actions" ${state.currentMessage ? '' : 'disabled'}>${icon('zap', 13)} Eylem öner</button>`;
  }
  renderAIChat();
  renderAICommands();
}

function renderAIChat() {
  const scroll = $('#ai-chat-scroll');
  if (!scroll) return;
  if (!state.ai.chat.length) {
    scroll.innerHTML = `
      <div class="ai-empty">
        <div class="ai-empty-orb">${icon('sparkles', 26)}</div>
        <h3>Nasıl yardımcı olabilirim?</h3>
        <p>Bir e-postayı özetleyebilir, yanıt taslağı yazabilir veya “E-posta işlemleri” sekmesinden gelen kutunuzu doğal dille yönetebilirsiniz.</p>
        <div class="ai-suggestions">
          <button type="button" class="suggestion" data-act="ai-quick" data-quick="summarize" ${state.currentMessage ? '' : 'disabled'}>${icon('zap', 14)} Seçili e-postayı özetle</button>
          <button type="button" class="suggestion" data-act="ai-quick" data-quick="reply" ${state.currentMessage ? '' : 'disabled'}>${icon('reply', 14)} Nazik bir yanıt yaz</button>
          <button type="button" class="suggestion" data-act="ai-tab" data-tab="command">${icon('command', 14)} Gelen kutumla ilgili komut ver</button>
        </div>
      </div>`;
    return;
  }
  const lastAssistant = [...state.ai.chat].reverse().find((m) => m.role === 'assistant');
  scroll.innerHTML = state.ai.chat
    .map((entry, index) => {
      if (entry.role === 'user') {
        return `<div class="ai-bubble user"><div class="bubble-meta">Siz</div><div class="bubble-text">${escapeHtml(entry.content).replace(/\n/g, '<br>')}</div></div>`;
      }
      if (entry.role === 'error') {
        return `<div class="ai-bubble error"><div class="bubble-meta">${icon('alert', 13)} Bağlantı hatası</div><div class="bubble-text">${escapeHtml(entry.content)}</div></div>`;
      }
      const isLast = entry === lastAssistant;
      return `<div class="ai-bubble assistant">
        <div class="bubble-meta">${icon('sparkles', 13)} ${escapeHtml(state.aiStatus?.label || 'Asistan')}</div>
        <div class="bubble-text">${escapeHtml(entry.content).replace(/\n/g, '<br>')}</div>
        ${isLast && state.ai.lastDraft ? `<div class="bubble-actions"><button class="text-btn" type="button" data-act="use-ai-draft">${icon('edit', 13)} Taslağa dönüştür</button></div>` : ''}
      </div>`;
    })
    .join('') + (state.ai.busy ? `<div class="ai-typing"><span></span><span></span><span></span></div>` : '');
  if (state.ai.open) scroll.scrollTop = scroll.scrollHeight;
}

const AI_SYSTEM = `Sen XShezz Mail uygulamasının yapay zekâ asistanısın. Kullanıcıya Türkçe, doğal, kısa ve net yanıtlar ver.
E-posta görevlerinde profesyonel ve nazik ol. Kullanıcı istemeden e-posta göndermeyi teklif etme; yalnızca taslak üret.
Verilmeyen bir bilgiyi uydurma. Kullanıcı bir işlem (silme, taşıma, arşivleme) isterse bunu "E-posta işlemleri" sekmesinden yapabileceğini kısaca hatırlat.`;

async function sendAIChat(text, { visibleText = null, extraSystem = '', draftReply = false } = {}) {
  const content = String(text || '').trim();
  if (!content || state.ai.busy) return;
  state.ai.chat.push({ role: 'user', content: visibleText || content });
  state.ai.busy = true;
  state.ai.lastDraft = draftReply ? state.ai.lastDraft : '';
  state.ai.lastPrompt = draftReply ? 'reply' : 'chat';
  renderAIChat();
  try {
    const context = contextPrompt();
    const history = state.ai.chat
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));
    if (history.length && history[history.length - 1].role === 'user' && history[history.length - 1].content === (visibleText || content)) {
      // visible label differs from actual prompt; replace last user message with full prompt
      history[history.length - 1] = { role: 'user', content };
    }
    const system = [AI_SYSTEM, extraSystem, context].filter(Boolean).join('\n\n');
    const result = await invoke(api.ai.chat, { messages: history, system, temperature: 0.5, maxTokens: 1100 });
    state.ai.chat.push({ role: 'assistant', content: result.text });
    if (draftReply) state.ai.lastDraft = result.text;
  } catch (err) {
    state.ai.chat.push({ role: 'error', content: err.message });
    toast('AI yanıt veremedi: ' + err.message, 'error', 6000);
  } finally {
    state.ai.busy = false;
    renderAIChat();
  }
}

function runQuickAI(kind) {
  const message = state.currentMessage;
  if (!message && kind !== 'shorter') {
    toast('Önce bir e-posta açın.', 'warning');
    return;
  }
  if (kind === 'summarize') {
    sendAIChat(
      `Aşağıdaki e-postayı Türkçe, en fazla 5 kısa madde hâlinde özetle. Önemli tarihleri, talepleri ve eylem maddelerini belirt.\n\nKonu: ${message.subject}\nGönderen: ${senderOf(message)}\n\n${oneline(stripHtml(message.html || message.text), 9000)}`,
      { visibleText: 'Bu e-postayı özetle', extraSystem: 'Yalnızca özet isteniyor; e-posta gönderme.' }
    );
  } else if (kind === 'reply') {
    sendAIChat(
      `Aşağıdaki e-postaya gönderenin diline uygun, kısa ve profesyonel bir yanıt taslağı yaz. Selamlama ve imza dışında yalnızca e-posta gövdesini döndür.\n\nKonu: ${message.subject}\nGönderen: ${senderOf(message)} <${senderAddress(message)}>\n\n${oneline(stripHtml(message.html || message.text), 9000)}`,
      { visibleText: 'Bu e-postaya yanıt taslağı yaz', extraSystem: 'Sadece gövde metni üret; konu satırı veya açıklama ekleme.', draftReply: true }
    );
  } else if (kind === 'shorter') {
    const last = [...state.ai.chat].reverse().find((m) => m.role === 'assistant');
    if (!last) return;
    sendAIChat(`Şu yanıtı yarıya indir, anlamı koru ve yalnızca kısa metni döndür:\n\n${last.content}`, { visibleText: 'Daha kısa yaz' });
  } else if (kind === 'actions') {
    setAITab('command');
    const input = $('#ai-command-input');
    if (input) {
      input.value = 'Bu e-postayla ilgili yapabileceğim işlemleri öner';
      input.focus();
    }
  }
}

function setAITab(tab) {
  state.ai.tab = tab;
  $$('.ai-tab').forEach((node) => node.classList.toggle('active', node.dataset.tab === tab));
  $('#ai-chat-view')?.classList.toggle('hidden', tab !== 'chat');
  $('#ai-command-view')?.classList.toggle('hidden', tab !== 'command');
  const glow = $('.ai-tab-glow');
  if (glow) glow.style.transform = tab === 'command' ? 'translateX(100%)' : 'translateX(0)';
  if (tab === 'command') {
    setTimeout(() => $('#ai-command-input')?.focus(), 80);
    renderAICommands();
  }
}

function openAIDrawer(tab = 'chat') {
  state.ai.open = true;
  const drawer = $('#ai-drawer');
  if (drawer) {
    drawer.classList.remove('hidden');
    drawer.setAttribute('aria-hidden', 'false');
  }
  setAITab(tab);
  renderAI();
  if (tab === 'chat') setTimeout(() => $('#ai-input')?.focus(), 160);
}

function closeAIDrawer() {
  state.ai.open = false;
  const drawer = $('#ai-drawer');
  if (drawer) {
    drawer.classList.add('hidden');
    drawer.setAttribute('aria-hidden', 'true');
  }
}

function renderAICommands() {
  const area = $('#ai-plan-area');
  const examples = $('#command-examples');
  if (examples && !examples.dataset.filled) {
    examples.dataset.filled = '1';
    examples.innerHTML = [
      'Spam klasörünü boşalt',
      'Amazon’dan gelenleri sil',
      'Son 3 e-postayı arşivle',
      'Tümünü okundu işaretle'
    ]
      .map((text) => `<button class="quick-chip" type="button" data-act="command-example" data-text="${escapeAttr(text)}">${escapeHtml(text)}</button>`)
      .join('');
  }
  if (!area) return;
  if (!state.ai.plans.length) {
    area.innerHTML = `
      <div class="ai-empty compact">
        <div class="ai-empty-orb small">${icon('zap', 22)}</div>
        <h3>Planlayıcı hazır</h3>
        <p>“Bankadan gelen son 3 maili sil”, “spam’ı temizle” veya “tümünü okundu işaretle” gibi komutlar deneyin.</p>
      </div>`;
    return;
  }
  area.innerHTML = state.ai.plans
    .map((plan, index) => {
      const actions = plan.actions || [];
      return `
        <div class="plan-block">
          <div class="plan-command">${escapeHtml(plan.text)}</div>
          <div class="plan-card ${plan.error ? 'has-error' : ''}">
            <div class="plan-head">
              <span class="plan-source">${plan.source === 'ai' ? icon('sparkles', 13) + ' AI planı' : icon('command', 13) + ' Kural tabanlı'}</span>
              ${plan.applied ? `<span class="plan-applied">${icon('check', 13)} Uygulandı</span>` : ''}
            </div>
            <p class="plan-reply">${escapeHtml(plan.reply || 'Plan hazır.')}</p>
            ${actions.length ? `<ul class="plan-actions">${actions.map((action) => `<li>${icon(action.destructive ? 'alert' : 'chevronRight', 13)} ${escapeHtml(action.description || action.action)}</li>`).join('')}</ul>` : ''}
            ${actions.length && !plan.applied ? `
              <div class="plan-buttons">
                <button class="btn primary small-btn" type="button" data-act="apply-plan" data-plan="${index}">${icon('check', 14)} Uygula</button>
                <button class="btn ghost small-btn" type="button" data-act="discard-plan" data-plan="${index}">Vazgeç</button>
              </div>` : ''}
          </div>
        </div>`;
    })
    .join('') + (state.ai.commandBusy ? `<div class="ai-typing"><span></span><span></span><span></span></div>` : '');
  const scroll = $('#ai-plan-area');
  if (state.ai.open) scroll.scrollTop = scroll.scrollHeight;
}

async function submitAICommand(text) {
  const command = String(text || '').trim();
  if (!command || state.ai.commandBusy) return;
  if (!state.activeAccountId || !state.folderPath) {
    toast('Önce bir hesap ve klasör seçin.', 'warning');
    return;
  }
  state.ai.commandBusy = true;
  state.ai.plans.push({ text: command, reply: 'Plan hazırlanıyor…', actions: [], source: 'ai', pending: true });
  renderAICommands();
  try {
    const metadata = state.messages.slice(0, 100).map((m) => ({
      uid: m.uid,
      subject: m.subject,
      from: m.from,
      seen: m.seen,
      flagged: m.flagged
    }));
    const plan = await invoke(api.ai.command, {
      text: command,
      folder: currentFolder(),
      folders: state.folders,
      messages: metadata
    });
    state.ai.plans.pop();
    state.ai.plans.push({
      text: command,
      reply: plan.reply,
      actions: plan.actions || [],
      source: plan.source || 'rules',
      provider: plan.provider,
      applied: false,
      error: plan.error
    });
  } catch (err) {
    state.ai.plans.pop();
    state.ai.plans.push({ text: command, reply: err.message, actions: [], source: 'rules', error: true, applied: false });
    toast('Komut işlenemedi: ' + err.message, 'error', 6000);
  } finally {
    state.ai.commandBusy = false;
    renderAICommands();
  }
}

async function applyAIPlan(index) {
  const plan = state.ai.plans[index];
  if (!plan || !plan.actions?.length) return;
  const risky = plan.actions.some((a) => a.destructive || ['delete', 'empty'].includes(a.action));
  if (risky) {
    const confirmed = await confirmDialog({
      title: 'Plan uygulanacak',
      message: 'Bu plan silme veya boşaltma içeriyor. İşlem geri alınamayabilir. Devam edilsin mi?',
      confirmText: 'Uygula',
      danger: true
    });
    if (!confirmed) return;
  }
  const account = activeAccount();
  if (!account) return;
  let success = 0;
  const failures = [];
  for (const action of plan.actions) {
    try {
      await invoke(api.mail.action, {
        accountId: account.id,
        folder: action.folderPath || state.folderPath,
        action: action.action,
        uids: action.uids || [],
        targetPath: action.targetPath
      });
      success += 1;
    } catch (err) {
      failures.push(err.message);
    }
  }
  plan.applied = failures.length === 0;
  if (failures.length) {
    plan.reply += ` (${failures.length} işlem başarısız: ${failures[0]})`;
    toast('Bazı işlemler uygulanamadı: ' + failures[0], 'error', 6500);
  } else {
    toast(`${success} işlem uygulandı.`, 'success');
  }
  state.currentMessage = null;
  state.activeUid = null;
  renderAICommands();
  await refreshAfterChange({ reloadMessages: true });
  renderReader();
}

/* ---------- Mail actions ---------- */

function toggleSelect(uid) {
  const key = String(uid);
  if (state.selectionMode) {
    if (state.selectedUids.has(key)) state.selectedUids.delete(key);
    else state.selectedUids.add(key);
  } else {
    state.selectionMode = true;
    state.selectedUids.add(key);
  }
  renderList();
}

function selectAllVisible() {
  const all = visibleMessages();
  const allSelected = all.length && all.every((m) => state.selectedUids.has(String(m.uid)));
  if (allSelected) state.selectedUids.clear();
  else all.forEach((m) => state.selectedUids.add(String(m.uid)));
  renderList();
}

function setFilter(filter) {
  state.filter = filter;
  renderList();
}

async function bulkAction(action) {
  const uids = [...state.selectedUids];
  if (!uids.length) return;
  const folder = currentFolder();
  const account = activeAccount();
  if (!account || !folder) return;
  if (action === 'trash' && folder.kind === 'trash') {
    const ok = await confirmDialog({
      title: 'Kalıcı olarak silinsin mi?',
      message: `${uids.length} e-posta çöp kutusundan kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
      confirmText: 'Kalıcı sil',
      danger: true
    });
    if (!ok) return;
  }
  try {
    await invoke(api.mail.action, { accountId: account.id, folder: folder.path, action, uids });
    state.selectedUids.clear();
    state.selectionMode = false;
    if (state.activeUid && uids.includes(String(state.activeUid)) && ['trash', 'spam', 'archive'].includes(action)) {
      state.currentMessage = null;
      state.activeUid = null;
    }
    toast(action === 'read' ? 'Okundu olarak işaretlendi.' : action === 'unread' ? 'Okunmadı olarak işaretlendi.' : 'İşlem uygulandı.', 'success', 2500);
    await refreshAfterChange();
    renderReader();
  } catch (err) {
    toast('İşlem başarısız: ' + err.message, 'error');
  }
}

async function messageAction(action, extra = {}) {
  const account = activeAccount();
  const folder = currentFolder();
  const message = state.currentMessage;
  if (!account || !folder || !message) return;
  const folderKind = folder.kind;
  let apiAction = action;
  let targetPath = extra.targetPath;
  if (action === 'move-inbox') {
    const inbox = findFolderByKind('inbox');
    if (!inbox) {
      toast('Gelen kutusu klasörü bulunamadı.', 'error');
      return;
    }
    apiAction = 'move';
    targetPath = inbox.path;
  }
  if (action === 'trash' && folderKind === 'trash') {
    const ok = await confirmDialog({
      title: 'Kalıcı olarak silinsin mi?',
      message: 'Bu e-posta çöp kutusundan kalıcı olarak silinecek. Bu işlem geri alınamaz.',
      confirmText: 'Kalıcı sil',
      danger: true
    });
    if (!ok) return;
  }
  const moving = ['trash', 'spam', 'archive', 'delete', 'move-inbox'].includes(action);
  try {
    await invoke(api.mail.action, { accountId: account.id, folder: folder.path, action: apiAction, uids: [message.uid], targetPath });
    const messages = {
      trash: 'Çöp kutusuna taşındı.',
      spam: 'Gereksiz olarak işaretlendi.',
      archive: 'Arşivlendi.',
      delete: 'Silindi.',
      'move-inbox': 'Gelen kutusuna taşındı.'
    };
    toast(messages[action] || 'İşlem uygulandı.', 'success', 2400);
    if (moving) {
      state.currentMessage = null;
      state.activeUid = null;
    }
    await refreshAfterChange({ reloadMessages: true });
    renderReader();
  } catch (err) {
    toast('İşlem başarısız: ' + err.message, 'error');
  }
}

async function toggleStar() {
  const account = activeAccount();
  const folder = currentFolder();
  const message = state.currentMessage;
  if (!account || !folder || !message) return;
  const next = !message.flagged;
  message.flagged = next;
  const row = state.messages.find((m) => String(m.uid) === String(message.uid));
  if (row) row.flagged = next;
  renderList();
  renderReader();
  try {
    await invoke(api.mail.action, {
      accountId: account.id,
      folder: folder.path,
      action: next ? 'flag' : 'unflag',
      uids: [message.uid]
    });
  } catch (err) {
    message.flagged = !next;
    if (row) row.flagged = !next;
    renderList();
    renderReader();
    toast('Yıldız güncellenemedi: ' + err.message, 'error');
  }
}

async function toggleReadState() {
  const account = activeAccount();
  const folder = currentFolder();
  const message = state.currentMessage;
  if (!account || !folder || !message) return;
  const next = !message.seen;
  message.seen = next;
  const row = state.messages.find((m) => String(m.uid) === String(message.uid));
  if (row) row.seen = next;
  renderList();
  renderReader();
  try {
    await invoke(api.mail.action, {
      accountId: account.id,
      folder: folder.path,
      action: next ? 'read' : 'unread',
      uids: [message.uid]
    });
    await refreshFoldersQuiet();
  } catch (err) {
    message.seen = !next;
    if (row) row.seen = !next;
    renderList();
    renderReader();
    toast('Okundu durumu değiştirilemedi: ' + err.message, 'error');
  }
}

async function saveAttachment(index, filename) {
  const account = activeAccount();
  const folder = currentFolder();
  const message = state.currentMessage;
  if (!account || !folder || !message) return;
  try {
    const result = await invoke(api.mail.saveAttachment, {
      accountId: account.id,
      folder: folder.path,
      uid: message.uid,
      index: Number(index),
      filename
    });
    if (result?.path) toast('Ek kaydedildi: ' + result.path, 'success', 5000);
  } catch (err) {
    toast('Ek kaydedilemedi: ' + err.message, 'error');
  }
}

async function showImages() {
  if (!state.currentMessage) return;
  await openMessage(state.currentMessage.uid, { allowImages: true, force: true });
}

function openFolderMenu(anchor) {
  const folder = currentFolder();
  const items = [
    { label: 'Yenile', icon: 'refresh', onSelect: () => loadMessages() },
    { label: 'Tümünü okundu işaretle', icon: 'checkCircle', onSelect: () => markAllRead() }
  ];
  if (folder && ['spam', 'trash'].includes(folder.kind)) {
    items.push({
      label: 'Bu klasörü boşalt',
      icon: 'trash2',
      danger: true,
      hint: 'Geri alınamaz',
      onSelect: () => emptyCurrentFolder()
    });
  }
  items.push({ separator: true });
  items.push({ label: 'Hesabı yenile', icon: 'refresh', onSelect: () => refreshAllData() });
  showPopover(anchor, items, { width: 250 });
}

function openMessageMenu(anchor) {
  const message = state.currentMessage;
  if (!message) return;
  showPopover(
    anchor,
    [
      {
        label: message.seen ? 'Okunmadı işaretle' : 'Okundu işaretle',
        icon: 'mail',
        onSelect: () => toggleReadState()
      },
      { label: message.flagged ? 'Yıldızı kaldır' : 'Yıldızla', icon: 'star', onSelect: () => toggleStar() },
      { separator: true },
      { label: 'Arşivle', icon: 'archive', onSelect: () => messageAction('archive') },
      { label: 'Gereksiz', icon: 'shield', onSelect: () => messageAction('spam') },
      { label: 'Çöp kutusuna taşı', icon: 'trash', danger: true, onSelect: () => messageAction('trash') }
    ],
    { width: 240, align: 'end' }
  );
}

async function markAllRead() {
  const account = activeAccount();
  const folder = currentFolder();
  if (!account || !folder) return;
  try {
    await invoke(api.mail.action, { accountId: account.id, folder: folder.path, action: 'markAllRead', uids: [] });
    state.messages = state.messages.map((m) => ({ ...m, seen: true }));
    if (state.currentMessage) state.currentMessage.seen = true;
    renderList();
    renderReader();
    await refreshFoldersQuiet();
    toast('Tüm e-postalar okundu olarak işaretlendi.', 'success');
  } catch (err) {
    toast('İşlem başarısız: ' + err.message, 'error');
  }
}

async function emptyCurrentFolder() {
  const account = activeAccount();
  const folder = currentFolder();
  if (!account || !folder) return;
  const ok = await confirmDialog({
    title: 'Klasör boşaltılsın mı?',
    message: `“${folderDisplayName(folder)}” klasöründeki tüm e-postalar kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
    confirmText: 'Boşalt',
    danger: true
  });
  if (!ok) return;
  try {
    await invoke(api.mail.action, { accountId: account.id, folder: folder.path, action: 'empty', uids: [] });
    state.currentMessage = null;
    state.activeUid = null;
    state.messages = [];
    renderReader();
    await refreshAfterChange();
    toast('Klasör boşaltıldı.', 'success');
  } catch (err) {
    toast('Klasör boşaltılamadı: ' + err.message, 'error');
  }
}

async function refreshAllData() {
  await loadFolders({ quiet: true });
  await loadMessages({ quiet: true });
  toast('Gelen kutusu yenilendi.', 'success', 1800);
}

async function showProfileMenu(anchor) {
  const items = state.profiles.map((profile) => ({
    label: `${profile.emoji || '✨'}  ${profile.name}`,
    icon: 'user',
    active: profile.id === state.activeProfileId,
    hint: `${profileAccounts(profile.id).length} hesap`,
    onSelect: () => {
      if (profile.id === state.activeProfileId) return;
      switchProfile(profile.id);
    }
  }));
  items.push({ separator: true });
  items.push({ label: 'Yeni profil', icon: 'plus', onSelect: () => openProfileModal(null) });
  items.push({ label: 'Profilleri yönet', icon: 'users', onSelect: () => openSettings('profiles') });
  showPopover(anchor, items, { width: 270 });
}

/* ---------- Compose ---------- */

function composeSignature(account) {
  if (!account?.signatureHtml) return '';
  return `<div class="xs-signature">${extractEmailBody(account.signatureHtml)}</div>`;
}

function quoteHtml(message) {
  const header = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:12px;color:#6b7694;border-top:1px solid #e4e8f1;padding-top:12px;margin:18px 0 10px;">
    <strong style="color:#323b55">${escapeHtml(message.subject || '(Konu yok)')}</strong><br>
    Kimden: ${escapeHtml(senderOf(message))} &lt;${escapeHtml(senderAddress(message))}&gt;<br>
    Tarih: ${escapeHtml(formatFullDate(message.date))}<br>
    Kime: ${escapeHtml(addressListText(message.to) || activeAccount()?.email || '')}
  </div>`;
  const body = extractEmailBody(message.html || `<p>${escapeHtml(message.text || '')}</p>`);
  return `${header}<blockquote style="margin:0;padding:0 0 0 14px;border-left:2px solid #dfe4f0;color:#4b556f;">${body}</blockquote>`;
}

function sanitizeOutgoing(html) {
  try {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    doc.querySelectorAll('script, iframe, object, embed, link, meta').forEach((node) => node.remove());
    doc.querySelectorAll('*').forEach((node) => {
      for (const attr of [...node.attributes]) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) node.removeAttribute(attr.name);
        if ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(attr.value)) node.removeAttribute(attr.name);
      }
    });
    return doc.body ? doc.body.innerHTML : '';
  } catch {
    return escapeHtml(html);
  }
}

function openComposeFromMessage(message, mode = 'reply') {
  if (!message) return;
  openCompose({ mode, message });
}

function openCompose({ mode = 'new', message = null, draft = null, aiDraft = '', accountId = null } = {}) {
  const accounts = profileAccounts();
  if (!accounts.length) {
    toast('E-posta yazmak için önce bir hesap ekleyin.', 'warning');
    openAccountEditor({ provider: 'gmail' });
    return;
  }
  if (state.compose) {
    toast('Zaten açık bir taslak var.', 'warning');
    return;
  }
  const source = draft || message;
  const chosen = accounts.find((a) => a.id === (accountId || (source && activeAccount()?.id) || state.activeAccountId)) || accounts[0];
  let to = '';
  let cc = '';
  let subject = '';
  let html = '';
  let draftUid = null;
  let draftFolder = null;
  let inReplyTo = '';
  let references = '';
  if (draft) {
    to = addressListText(draft.to);
    cc = addressListText(draft.cc || []);
    subject = draft.subject || '';
    html = extractEmailBody(draft.html || `<p>${escapeHtml(draft.text || '')}</p>`);
    draftUid = draft.uid;
    draftFolder = state.folderPath;
    inReplyTo = draft.inReplyTo || '';
    references = draft.references || '';
  } else if (mode === 'reply' && message) {
    to = senderAddress(message);
    subject = /^re:/i.test(message.subject || '') ? message.subject : `Re: ${message.subject || ''}`;
    inReplyTo = message.messageId || '';
    references = [message.references, message.messageId].filter(Boolean).join(' ');
    html = `<p><br></p>${composeSignature(chosen)}<br>${quoteHtml(message)}`;
  } else if (mode === 'forward' && message) {
    subject = /^fwd?:/i.test(message.subject || '') ? message.subject : `Fwd: ${message.subject || ''}`;
    html = `<p><br></p>${composeSignature(chosen)}<br>${quoteHtml(message)}`;
  } else {
    subject = '';
    html = `<p><br></p>${composeSignature(chosen)}`;
  }
  if (aiDraft) {
    const paragraphs = String(aiDraft)
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
    html = `${paragraphs}${composeSignature(chosen)}<br>${message ? quoteHtml(message) : ''}`;
  }
  state.compose = {
    mode: draft ? 'draft' : mode,
    accountId: chosen.id,
    to,
    cc,
    bcc: '',
    showCc: Boolean(cc),
    subject,
    html,
    attachments: [],
    draftUid,
    draftFolder,
    inReplyTo,
    references,
    sourceMessage: message,
    dirty: Boolean(draft || aiDraft),
    sending: false,
    error: ''
  };
  renderComposeModal();
}

function composeModeTitle() {
  const mode = state.compose?.mode;
  if (mode === 'reply') return 'Yanıtla';
  if (mode === 'forward') return 'İlet';
  if (mode === 'draft') return 'Taslağı düzenle';
  return 'Yeni e-posta';
}

function renderComposeModal() {
  const compose = state.compose;
  if (!compose) return;
  const accounts = profileAccounts();
  const account = accounts.find((a) => a.id === compose.accountId) || accounts[0];
  const localOnly = account?.local && (account.localStoreOnly !== false || !account.smtp?.host);
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop compose-backdrop" id="compose-backdrop">
      <div class="compose-modal glass" role="dialog" aria-modal="true" aria-label="${escapeAttr(composeModeTitle())}">
        <header class="compose-head">
          <div class="compose-title">
            <span class="compose-mark">${icon('mail', 18)}</span>
            <div><strong>${escapeHtml(composeModeTitle())}</strong><small>${localOnly ? 'Yerel mod — mesaj cihazda saklanır' : 'IMAP / SMTP ile güvenli gönderim'}</small></div>
          </div>
          <div class="compose-head-actions">
            <button class="icon-btn" type="button" title="Kapat" data-act="close-compose">${icon('x', 18)}</button>
          </div>
        </header>
        <div class="compose-fields">
          <div class="compose-field">
            <label>Kimden</label>
            <select id="compose-from" class="compose-select">
              ${accounts
                .map(
                  (a) =>
                    `<option value="${escapeAttr(a.id)}" ${a.id === compose.accountId ? 'selected' : ''}>${escapeHtml(a.name)} · ${escapeHtml(a.email)}${a.local ? ' (yerel)' : ''}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="compose-field">
            <label>Kime</label>
            <input id="compose-to" class="compose-input" type="text" placeholder="ornek@eposta.com" value="${escapeAttr(compose.to)}" autocomplete="off" />
            <button class="compose-cc-toggle" type="button" data-act="toggle-cc">Cc / Bcc</button>
          </div>
          <div class="compose-field ${compose.showCc ? '' : 'hidden'}" id="compose-cc-field">
            <label>Cc</label>
            <input id="compose-cc" class="compose-input" type="text" placeholder="cc@eposta.com" value="${escapeAttr(compose.cc)}" autocomplete="off" />
          </div>
          <div class="compose-field ${compose.showCc ? '' : 'hidden'}" id="compose-bcc-field">
            <label>Bcc</label>
            <input id="compose-bcc" class="compose-input" type="text" placeholder="bcc@eposta.com" value="${escapeAttr(compose.bcc)}" autocomplete="off" />
          </div>
          <div class="compose-field">
            <label>Konu</label>
            <input id="compose-subject" class="compose-input" type="text" placeholder="Konu" value="${escapeAttr(compose.subject)}" autocomplete="off" />
          </div>
        </div>
        <div class="editor-toolbar">
          <button class="tool-btn" type="button" title="Kalın" data-act="editor-format" data-format="bold">${icon('bold', 15)}</button>
          <button class="tool-btn" type="button" title="İtalik" data-act="editor-format" data-format="italic">${icon('italic', 15)}</button>
          <button class="tool-btn" type="button" title="Altı çizili" data-act="editor-format" data-format="underline">${icon('underline', 15)}</button>
          <span class="tool-sep"></span>
          <button class="tool-btn" type="button" title="Madde listesi" data-act="editor-format" data-format="insertUnorderedList">${icon('list', 15)}</button>
          <button class="tool-btn" type="button" title="Bağlantı" data-act="editor-format" data-format="link">${icon('link', 15)}</button>
          <button class="tool-btn" type="button" title="Biçimi temizle" data-act="editor-format" data-format="removeFormat">${icon('removeFormat', 15)}</button>
          <span class="tool-spacer"></span>
          <button class="tool-btn attach-tool" type="button" title="Dosya ekle" data-act="compose-attach">${icon('paperclip', 15)}</button>
        </div>
        <div id="compose-editor" class="compose-editor" contenteditable="true" data-placeholder="Mesajınızı yazın…" role="textbox" aria-multiline="true"></div>
        <div id="compose-attachments" class="compose-attachments hidden"></div>
        <div id="compose-status" class="compose-status ${localOnly ? 'local-note' : ''}">
          ${localOnly ? `${icon('database', 13)} Bu hesap yalnızca cihazda saklar; gerçek alıcıya teslim edilmez.` : `${icon('lock', 13)} Bağlantı sağlayıcınızın SMTP sunucusu üzerinden gönderilir.`}
        </div>
        <footer class="compose-foot">
          <button class="btn ghost" type="button" data-act="compose-draft" ${compose.sending ? 'disabled' : ''}>${icon('file', 15)} Taslak kaydet</button>
          <span class="compose-spacer"></span>
          <span class="compose-hint">Ctrl + Enter ile gönder</span>
          <button class="btn primary" type="button" data-act="compose-send" ${compose.sending ? 'disabled' : ''} id="compose-send-btn">${icon('send', 15)} Gönder</button>
        </footer>
      </div>
    </div>`;
  const editor = $('#compose-editor');
  if (editor) {
    editor.innerHTML = compose.html;
    editor.addEventListener('input', () => {
      if (!state.compose) return;
      state.compose.dirty = true;
      state.compose.html = editor.innerHTML;
    });
    editor.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        sendCompose();
      }
    });
    setTimeout(() => editor.focus(), 60);
  }
  $('#compose-to')?.addEventListener('input', (event) => {
    if (state.compose) state.compose.to = event.target.value;
  });
  $('#compose-cc')?.addEventListener('input', (event) => {
    if (state.compose) state.compose.cc = event.target.value;
  });
  $('#compose-bcc')?.addEventListener('input', (event) => {
    if (state.compose) state.compose.bcc = event.target.value;
  });
  $('#compose-subject')?.addEventListener('input', (event) => {
    if (state.compose) state.compose.subject = event.target.value;
  });
  $('#compose-from')?.addEventListener('change', (event) => {
    if (!state.compose) return;
    state.compose.accountId = event.target.value;
    updateComposeLocalHint();
  });
  renderComposeAttachments();
}

function updateComposeLocalHint() {
  const account = profileAccounts().find((a) => a.id === state.compose?.accountId);
  if (!account) return;
  const localOnly = account.local && (account.localStoreOnly !== false || !account.smtp?.host);
  const status = $('#compose-status');
  if (status) {
    status.className = 'compose-status' + (localOnly ? ' local-note' : '');
    status.innerHTML = localOnly
      ? `${icon('database', 13)} Bu hesap yalnızca cihazda saklar; gerçek alıcıya teslim edilmez.`
      : `${icon('lock', 13)} Bağlantı sağlayıcınızın SMTP sunucusu üzerinden gönderilir.`;
  }
}

function renderComposeAttachments() {
  const holder = $('#compose-attachments');
  if (!holder) return;
  const files = state.compose?.attachments || [];
  holder.classList.toggle('hidden', !files.length);
  holder.innerHTML = files
    .map(
      (file, index) => `<span class="attachment-chip">${icon('paperclip', 13)} <span>${escapeHtml(file.name)}</span><small>${formatBytes(file.size)}</small><button type="button" title="Kaldır" data-act="remove-attachment" data-index="${index}">${icon('x', 12)}</button></span>`
    )
    .join('');
}

function collectCompose() {
  const compose = state.compose;
  if (!compose) return null;
  const editor = $('#compose-editor');
  return {
    accountId: compose.accountId,
    to: $('#compose-to')?.value.trim() || '',
    cc: compose.showCc ? $('#compose-cc')?.value.trim() || '' : '',
    bcc: compose.showCc ? $('#compose-bcc')?.value.trim() || '' : '',
    subject: $('#compose-subject')?.value.trim() || '',
    html: sanitizeOutgoing(editor?.innerHTML || ''),
    text: editor?.innerText || '',
    attachments: compose.attachments.map((file) => ({ path: file.path, name: file.name })),
    inReplyTo: compose.inReplyTo,
    references: compose.references
  };
}

function setComposeStatus(text, type = '') {
  const node = $('#compose-status');
  if (!node) return;
  node.className = `compose-status ${type}`;
  node.innerHTML = text;
}

async function sendCompose() {
  const compose = state.compose;
  if (!compose || compose.sending) return;
  const payload = collectCompose();
  if (!payload) return;
  if (!payload.to) {
    toast('En az bir alıcı girin.', 'warning');
    $('#compose-to')?.focus();
    return;
  }
  compose.sending = true;
  const sendBtn = $('#compose-send-btn');
  if (sendBtn) {
    sendBtn.disabled = true;
    sendBtn.innerHTML = `<span class="mini-loader light"></span> Gönderiliyor…`;
  }
  setComposeStatus(`${icon('send', 13)} E-posta gönderiliyor…`);
  try {
    const result = await invoke(api.mail.send, payload);
    if (result?.storedLocally) {
      toast('Mesaj cihazda gönderilmiş olarak saklandı (yerel mod).', 'success', 4200);
    } else {
      toast('E-posta gönderildi.', 'success');
    }
    if (compose.draftUid && compose.draftFolder) {
      invoke(api.mail.action, {
        accountId: compose.accountId,
        folder: compose.draftFolder,
        action: 'delete',
        uids: [compose.draftUid]
      }).catch(() => {});
    }
    state.compose.dirty = false;
    closeCompose(true);
    await refreshAfterChange({ reloadMessages: true });
  } catch (err) {
    compose.sending = false;
    if (sendBtn) {
      sendBtn.disabled = false;
      sendBtn.innerHTML = `${icon('send', 15)} Gönder`;
    }
    setComposeStatus(`${icon('alert', 13)} ${escapeHtml(err.message)}`, 'error');
    toast('Gönderilemedi: ' + err.message, 'error', 6000);
  }
}

async function saveComposeDraft() {
  const compose = state.compose;
  if (!compose || compose.sending) return;
  const payload = collectCompose();
  if (!payload) return;
  compose.sending = true;
  setComposeStatus(`${icon('file', 13)} Taslak kaydediliyor…`);
  try {
    await invoke(api.mail.draft, { accountId: compose.accountId, message: payload });
    toast('Taslak kaydedildi.', 'success');
    state.compose.dirty = false;
    closeCompose(true);
    await refreshAfterChange({ reloadMessages: true });
  } catch (err) {
    compose.sending = false;
    setComposeStatus(`${icon('alert', 13)} Taslak kaydedilemedi: ${escapeHtml(err.message)}`, 'error');
    toast('Taslak kaydedilemedi: ' + err.message, 'error');
  }
}

async function closeCompose(force = false) {
  if (!state.compose) return;
  if (state.compose.sending && !force) return;
  if (!force && state.compose.dirty) {
    const ok = await confirmDialog({
      title: 'Taslak kapatılsın mı?',
      message: 'Kaydedilmemiş değişiklikler kaybolacak.',
      confirmText: 'Kapat',
      danger: true
    });
    if (!ok) return;
  }
  state.compose = null;
  $('#modal-root').innerHTML = '';
}

function toggleCcFields() {
  if (!state.compose) return;
  state.compose.showCc = !state.compose.showCc;
  $('#compose-cc-field')?.classList.toggle('hidden', !state.compose.showCc);
  $('#compose-bcc-field')?.classList.toggle('hidden', !state.compose.showCc);
  if (state.compose.showCc) setTimeout(() => $('#compose-cc')?.focus(), 30);
}

async function addComposeAttachments() {
  if (!state.compose) return;
  try {
    const result = await invoke(api.mail.pickAttachments);
    if (!result?.files?.length) return;
    for (const file of result.files) {
      if (!state.compose.attachments.some((a) => a.path === file.path)) state.compose.attachments.push(file);
    }
    renderComposeAttachments();
    state.compose.dirty = true;
  } catch (err) {
    toast('Dosya eklenemedi: ' + err.message, 'error');
  }
}

function editorFormat(format) {
  const editor = $('#compose-editor');
  if (!editor) return;
  editor.focus();
  if (format === 'link') {
    const selection = window.getSelection()?.toString() || '';
    promptDialog({ title: 'Bağlantı ekle', label: 'Adres', value: 'https://', placeholder: 'https://ornek.com' }).then((url) => {
      if (!url) return;
      editor.focus();
      const safe = /^(https?:|mailto:)/i.test(url) ? url : 'https://' + url;
      if (selection) document.execCommand('createLink', false, safe);
      else document.execCommand('insertHTML', false, `<a href="${escapeAttr(safe)}" target="_blank">${escapeHtml(safe)}</a>`);
      if (state.compose) state.compose.dirty = true;
    });
    return;
  }
  try {
    document.execCommand(format, false, null);
  } catch {
    /* desteklenmeyen komut */
  }
  if (state.compose) state.compose.dirty = true;
}

/* ---------- Settings ---------- */

const SETTINGS_TABS = [
  { id: 'appearance', label: 'Görünüm', icon: 'palette', hint: 'Tema, renk, cam efekti' },
  { id: 'profiles', label: 'Profiller', icon: 'users', hint: 'Kişisel, iş, deneysel' },
  { id: 'accounts', label: 'Hesaplar', icon: 'at', hint: 'IMAP, SMTP, yerel kimlik' },
  { id: 'ai', label: 'Yapay Zekâ', icon: 'sparkles', hint: 'Ücretsiz, OpenAI, Gemini' },
  { id: 'updates', label: 'Güncellemeler', icon: 'download', hint: 'Yeni sürümler' },
  { id: 'web', label: 'Web Paneli', icon: 'globe', hint: 'Tarayıcıdan kontrol' },
  { id: 'privacy', label: 'Gizlilik', icon: 'shield', hint: 'Veriler ve güvenlik' },
  { id: 'about', label: 'Hakkında', icon: 'info', hint: 'Sürüm ve lisans' }
];

const WALLPAPERS = [
  { id: 'aurora', label: 'Aurora', hint: 'Menekşe ve turkuaz ışıklar' },
  { id: 'mesh', label: 'Mesh', hint: 'Renkli yumuşak geçişler' },
  { id: 'midnight', label: 'Gece', hint: 'Derin lacivert, sakin' },
  { id: 'sand', label: 'Kum', hint: 'Sıcak, aydınlık tonlar' },
  { id: 'plain', label: 'Düz', hint: 'En az hareket, en yüksek hız' },
  { id: 'custom', label: 'Özel', hint: 'Kendi görseliniz' }
];

function settingsTabMeta(tabId) {
  return SETTINGS_TABS.find((tab) => tab.id === tabId) || SETTINGS_TABS[0];
}

function openSettings(tab = 'appearance') {
  state.settingsOpen = true;
  state.settingsTab = SETTINGS_TABS.some((t) => t.id === tab) ? tab : 'appearance';
  renderSettings();
  const overlay = $('#settings-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden', 'false');
  }
}

function closeSettings() {
  state.settingsOpen = false;
  const overlay = $('#settings-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
    overlay.setAttribute('aria-hidden', 'true');
  }
}

function renderSettings() {
  const overlay = $('#settings-overlay');
  if (!overlay) return;
  const meta = settingsTabMeta(state.settingsTab);
  overlay.innerHTML = `
    <div class="settings-backdrop" data-act="close-settings"></div>
    <div class="settings-shell glass" role="dialog" aria-modal="true" aria-label="Ayarlar">
      <aside class="settings-nav">
        <div class="settings-nav-brand">
          <span class="settings-logo">${currentLogo(34)}</span>
          <span class="settings-brand-copy"><strong>${escapeHtml(state.settings?.appName || 'XShezz Mail')}</strong><small>v${escapeHtml(state.boot?.version || '1.0.0')} · MIT</small></span>
        </div>
        <nav class="settings-nav-list" role="tablist">
          ${SETTINGS_TABS.map(
            (tab) => `
            <button class="settings-nav-item ${tab.id === state.settingsTab ? 'active' : ''}" type="button" role="tab" aria-selected="${tab.id === state.settingsTab}" data-act="settings-tab" data-tab="${tab.id}">
              <span class="settings-nav-ic">${icon(tab.icon, 17)}</span>
              <span class="settings-nav-copy"><strong>${tab.label}</strong><small>${tab.hint}</small></span>
            </button>`
          ).join('')}
        </nav>
        <button class="settings-nav-foot" type="button" data-act="open-external" data-url="https://github.com/xshezz/xshezz-mail">
          ${icon('github', 14)} github.com/xshezz/xshezz-mail
        </button>
      </aside>
      <section class="settings-main">
        <header class="settings-head">
          <div class="settings-head-copy">
            <span class="settings-eyebrow">${meta.hint.toLocaleUpperCase('tr')}</span>
            <h2>${meta.label}</h2>
          </div>
          <div class="settings-head-actions">
            ${state.settingsTab === 'accounts' ? `<button class="btn ghost small-btn" type="button" data-act="add-account">${icon('plus', 14)} Hesap ekle</button>` : ''}
            ${state.settingsTab === 'profiles' ? `<button class="btn ghost small-btn" type="button" data-act="new-profile">${icon('plus', 14)} Yeni profil</button>` : ''}
            <button class="icon-btn" type="button" title="Ayarları kapat" data-act="close-settings">${icon('x', 18)}</button>
          </div>
        </header>
        <div class="settings-body" id="settings-body">
          ${renderSettingsTab(state.settingsTab)}
        </div>
      </section>
    </div>`;
  bindSettingsControls();
}

function renderSettingsTab(tab) {
  if (tab === 'profiles') return renderProfilesSettings();
  if (tab === 'accounts') return renderAccountsSettings();
  if (tab === 'ai') return renderAISettings();
  if (tab === 'updates') return renderUpdatesSettings();
  if (tab === 'web') return renderWebSettings();
  if (tab === 'privacy') return renderPrivacySettings();
  if (tab === 'about') return renderAboutSettings();
  return renderAppearanceSettings();
}

async function saveSettings(patch, message = '') {
  try {
    const result = await invoke(api.settings.update, patch);
    if (result?.state) applyPublicState(result.state);
    if (result?.web) state.web = result.web;
    if (result?.ai) {
      state.aiStatus = result.ai;
      renderAIStatus();
      renderSidebar();
    }
    if (message) toast(message, 'success', 2200);
    return result;
  } catch (err) {
    toast('Ayar kaydedilemedi: ' + err.message, 'error');
    throw err;
  }
}

function toggleRow(id, label, hint, checked, act, extra = '') {
  return `
    <div class="settings-row">
      <div class="settings-row-copy"><strong>${label}</strong>${hint ? `<small>${hint}</small>` : ''}</div>
      <label class="switch">
        <input type="checkbox" id="${escapeAttr(id)}" data-act-toggle="${escapeAttr(act)}" ${checked ? 'checked' : ''} ${extra} />
        <span></span>
      </label>
    </div>`;
}

/* --- Appearance --- */

function renderAppearanceSettings() {
  const theme = state.settings.theme || {};
  const mode = theme.mode || 'dark';
  return `
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Tema</h3><p>Uygulama genelinde koyu, aydınlık veya sistem temasını kullanın.</p></div></div>
      <div class="theme-modes">
        <button class="theme-mode ${mode === 'dark' ? 'active' : ''}" type="button" data-act="set-theme-mode" data-mode="dark">
          <span class="theme-preview dark"><span></span><span></span></span><strong>Koyu</strong><small>Gece kullanımı</small>
        </button>
        <button class="theme-mode ${mode === 'light' ? 'active' : ''}" type="button" data-act="set-theme-mode" data-mode="light">
          <span class="theme-preview light"><span></span><span></span></span><strong>Aydınlık</strong><small>Gündüz kullanımı</small>
        </button>
        <button class="theme-mode ${mode === 'system' ? 'active' : ''}" type="button" data-act="set-theme-mode" data-mode="system">
          <span class="theme-preview system"><span></span><span></span></span><strong>Sistem</strong><small>İşletim sistemine uy</small>
        </button>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Vurgu rengi</h3><p>Düğmeler, bağlantılar ve camsı vurgular bu renkten beslenir.</p></div></div>
      <div class="accent-swatches">
        ${ACCENTS.map(
          (color) => `<button class="accent-swatch ${String(theme.accent).toLowerCase() === color.toLowerCase() ? 'active' : ''}" type="button" style="--sw:${color}" title="${color}" data-act="set-accent" data-color="${color}"><span></span></button>`
        ).join('')}
        <label class="accent-custom" title="Özel renk seç">
          <input type="color" id="accent-picker" value="${escapeAttr(theme.accent || '#8b9dff')}" />
          <span>${icon('palette', 15)}</span>
        </label>
      </div>
      <div class="settings-row compact-row">
        <div class="settings-row-copy"><strong>İkincil renk (gradyan)</strong><small>Cam yüzeylerdeki ikinci ışık tonu.</small></div>
        <label class="accent-custom small" title="İkincil renk">
          <input type="color" id="accent2-picker" value="${escapeAttr(theme.accent2 || '#69e2d0')}" />
          <span>${icon('palette', 13)}</span>
        </label>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Cam efekti & biçim</h3><p>Camsılık yoğunluğunu, köşe yumuşaklığını ve yazı boyutunu ayarlayın.</p></div></div>
      <div class="slider-row">
        <label for="set-glass"><strong>Camsı yoğunluk</strong><small>Yüzeylerin saydamlığı ve bulanıklığı</small></label>
        <div class="slider-control"><input type="range" id="set-glass" min="20" max="92" value="${Number(theme.glass) || 62}" /><output id="set-glass-out">${Number(theme.glass) || 62}%</output></div>
      </div>
      <div class="slider-row">
        <label for="set-radius"><strong>Köşe yumuşaklığı</strong><small>Kart ve panellerin köşe yarıçapı</small></label>
        <div class="slider-control"><input type="range" id="set-radius" min="8" max="32" value="${Number(theme.radius) || 20}" /><output id="set-radius-out">${Number(theme.radius) || 20}px</output></div>
      </div>
      <div class="slider-row">
        <label for="set-fontscale"><strong>Yazı ölçeği</strong><small>Tüm arayüz metinleri</small></label>
        <div class="slider-control"><input type="range" id="set-fontscale" min="85" max="120" value="${Math.round((Number(theme.fontScale) || 1) * 100)}" /><output id="set-fontscale-out">${Math.round((Number(theme.fontScale) || 1) * 100)}%</output></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><strong>Yoğunluk</strong><small>Liste satırlarının sıkılığı</small></div>
        <div class="segmented small">
          <button class="${theme.density !== 'compact' ? 'active' : ''}" type="button" data-act="set-density" data-density="comfortable">Rahat</button>
          <button class="${theme.density === 'compact' ? 'active' : ''}" type="button" data-act="set-density" data-density="compact">Sıkı</button>
        </div>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Arka plan</h3><p>Uygulamanın derinlik hissini belirleyen atmosfer.</p></div></div>
      <div class="wallpaper-grid">
        ${WALLPAPERS.map(
          (wall) => `
          <button class="wallpaper-tile ${String(theme.wallpaper || 'aurora') === wall.id ? 'active' : ''}" type="button" data-act="set-wallpaper" data-wallpaper="${wall.id}">
            <span class="wallpaper-thumb wp-${wall.id}"></span>
            <strong>${wall.label}</strong><small>${wall.hint}</small>
          </button>`
        ).join('')}
      </div>
      ${theme.wallpaper === 'custom' ? `
        <div class="custom-wallpaper-actions">
          <button class="btn ghost small-btn" type="button" data-act="pick-wallpaper">${icon('image', 14)} Görsel seç</button>
          <small>${state.settings.customWallpaperDataUrl ? 'Özel görsel yüklü.' : 'Henüz özel görsel seçilmedi.'}</small>
        </div>` : ''}
    </section>

    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Kimlik</h3><p>Uygulama adı ve simgesi — her yerde bu görünür.</p></div></div>
      <div class="identity-row">
        <div class="identity-logo">${currentLogo(58)}</div>
        <div class="identity-fields">
          <label class="field-label" for="set-appname">Uygulama adı</label>
          <input class="input" id="set-appname" type="text" maxlength="40" value="${escapeAttr(state.settings.appName || 'XShezz Mail')}" />
          <div class="identity-actions">
            <button class="btn ghost small-btn" type="button" data-act="pick-logo">${icon('image', 14)} Simge seç</button>
            ${state.settings.logoDataUrl ? `<button class="btn ghost small-btn" type="button" data-act="reset-logo">${icon('refresh', 14)} Varsayılan logo</button>` : ''}
            <button class="btn primary small-btn" type="button" data-act="save-app-name">${icon('check', 14)} Kaydet</button>
          </div>
        </div>
      </div>
    </section>`;
}

/* --- Profiles --- */

function renderProfilesSettings() {
  return `
    <div class="settings-intro">
      <p>Profiller; iş, kişisel ve deneysel hesapları birbirinden ayırır. Her profilin kendi hesapları, klasörleri ve okuma tercihleri vardır.</p>
    </div>
    <div class="profile-grid">
      ${state.profiles.map((profile) => `
        <div class="profile-tile glass ${profile.id === state.activeProfileId ? 'active' : ''}">
          <div class="profile-tile-top">
            <span class="profile-avatar large" style="--pcolor:${escapeAttr(profile.color || '#8b9dff')}">${escapeHtml(profile.emoji || '✨')}</span>
            ${profile.id === state.activeProfileId ? `<span class="active-chip">${icon('check', 12)} Aktif</span>` : ''}
          </div>
          <div class="profile-tile-copy">
            <strong>${escapeHtml(profile.name)}</strong>
            <small>${profileAccounts(profile.id).length} hesap · ${profileAccounts(profile.id).map((a) => escapeHtml(a.email)).join(', ') || 'Hesap eklenmemiş'}</small>
          </div>
          <div class="profile-tile-actions">
            ${profile.id !== state.activeProfileId ? `<button class="btn ghost small-btn" type="button" data-act="switch-profile" data-id="${escapeAttr(profile.id)}">Bu profile geç</button>` : ''}
            <button class="icon-btn small" type="button" title="Düzenle" data-act="edit-profile" data-id="${escapeAttr(profile.id)}">${icon('edit', 15)}</button>
            ${state.profiles.length > 1 ? `<button class="icon-btn small danger" type="button" title="Sil" data-act="delete-profile" data-id="${escapeAttr(profile.id)}">${icon('trash', 15)}</button>` : ''}
          </div>
        </div>`).join('')}
      <button class="profile-tile add-profile-tile" type="button" data-act="new-profile">
        <span class="add-profile-plus">${icon('plus', 24)}</span>
        <strong>Yeni profil</strong>
        <small>İş veya kişisel düzen oluşturun.</small>
      </button>
    </div>
    <div class="settings-note">${icon('info', 14)} Bir profili silerken hesapları varsayılan profile taşınır; hiçbir e-posta kaybolmaz.</div>`;
}

/* --- Accounts --- */

function accountProviderLabel(account) {
  const provider = providerOf(account);
  return provider.label || account.provider;
}

function renderAccountsSettings() {
  const accounts = state.accounts;
  return `
    <div class="settings-intro">
      <p>XShezz yerel kimliği ile cihazda e-posta oluşturun; Gmail, Outlook, Yandex ve diğer IMAP/SMTP sağlayıcılarıyla gerçek hesaplarınızı bağlayın. Parolalar işletim sistemi kasasında şifrelenir.</p>
      <div class="intro-actions">
        <button class="btn primary small-btn" type="button" data-act="add-local-account">${icon('at', 14)} Yerel XShezz kimliği</button>
        <button class="btn ghost small-btn" type="button" data-act="add-account">${icon('plus', 14)} Sağlayıcı hesabı</button>
      </div>
    </div>
    ${accounts.length ? `
      <div class="account-settings-list">
        ${accounts.map((account) => `
          <div class="account-settings-row glass">
            <span class="account-avatar big" style="--acolor:${escapeAttr(account.color || '#8b9dff')}" data-fallback="${escapeAttr(initials(account.name, account.email).slice(0, 1))}">${escapeHtml(initials(account.name, account.email).slice(0, 1))}</span>
            <div class="account-settings-copy">
              <div class="account-settings-title"><strong>${escapeHtml(account.name || account.email)}</strong>${account.local ? '<span class="local-chip">YEREL</span>' : ''}${account.hasPassword ? `<span class="safe-chip">${icon('lock', 11)} şifre kayıtlı</span>` : '<span class="warn-chip">şifre yok</span>'}</div>
              <small>${escapeHtml(account.email)} · ${escapeHtml(accountProviderLabel(account))}</small>
              <small class="account-settings-meta">${account.local ? 'Cihazda saklanır' : `${escapeHtml(account.imap?.host || 'IMAP yok')} · ${escapeHtml(account.smtp?.host || 'SMTP yok')}`}</small>
            </div>
            <div class="account-settings-actions">
              <button class="icon-btn small" type="button" title="Bağlantıyı test et" data-act="test-account" data-id="${escapeAttr(account.id)}">${icon('zap', 15)}</button>
              <button class="icon-btn small" type="button" title="Düzenle" data-act="edit-account" data-id="${escapeAttr(account.id)}">${icon('edit', 15)}</button>
              <button class="icon-btn small danger" type="button" title="Kaldır" data-act="delete-account" data-id="${escapeAttr(account.id)}">${icon('trash', 15)}</button>
            </div>
          </div>`).join('')}
      </div>` : `
      <div class="settings-empty">
        <span class="settings-empty-icon">${icon('at', 30)}</span>
        <h3>Henüz hesap yok</h3>
        <p>Gmail, Outlook veya Yandex hesabınızı bağlayın. Dilerseniz yalnızca cihazda çalışan bir <strong>@mail.xshezz.com</strong> kimliği oluşturun.</p>
        <div class="settings-empty-actions">
          <button class="btn primary" type="button" data-act="add-account">${icon('plus', 15)} Hesap bağla</button>
          <button class="btn ghost" type="button" data-act="add-local-account">${icon('at', 15)} Yerel kimlik</button>
        </div>
      </div>`}
    <div class="settings-note">${icon('shield', 14)} Sağlayıcılar çoğu zaman normal parola yerine <strong>uygulama şifresi</strong> ister. Hesap eklerken sağlayıcı yardım bağlantısını kullanabilirsiniz.</div>`;
}

/* --- AI --- */

function renderAISettings() {
  const ai = state.settings.ai || {};
  const provider = ai.provider || 'free';
  const keys = state.secretFlags || {};
  return `
    <div class="settings-intro">
      <p>XShezz AI; özetleme, yanıt taslağı ve doğal dilde e-posta yönetimi sunar. <strong>Yerleşik ücretsiz mod</strong> deneysele dayanır ve anahtar gerektirmez; üretim kullanımı için kendi OpenAI, Gemini anahtarınızı veya yerel Ollama sunucunuzu öneririz.</p>
    </div>
    <div class="provider-grid ai-provider-grid">
      ${[
        { id: 'free', label: 'Yerleşik Ücretsiz', hint: 'Anahtarsız · deneysel', icon: 'zap' },
        { id: 'openai', label: 'OpenAI / ChatGPT', hint: 'Kendi API anahtarınız', icon: 'sparkles' },
        { id: 'gemini', label: 'Google Gemini', hint: 'Kendi API anahtarınız', icon: 'layers' },
        { id: 'ollama', label: 'Ollama', hint: 'Tamamen yerel model', icon: 'database' }
      ].map((item) => `
        <button class="ai-provider-card ${provider === item.id ? 'active' : ''}" type="button" data-act="set-ai-provider" data-provider="${item.id}">
          <span class="ai-provider-ic">${icon(item.icon, 19)}</span>
          <strong>${item.label}</strong><small>${item.hint}</small>
          ${item.id === 'free' ? '<span class="experimental-chip">DENEYSEL</span>' : ''}
          ${item.id === 'openai' && keys.openai ? '<span class="configured-chip">anahtar kayıtlı</span>' : ''}
          ${item.id === 'gemini' && keys.gemini ? '<span class="configured-chip">anahtar kayıtlı</span>' : ''}
        </button>`).join('')}
    </div>

    ${provider === 'free' ? `
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Ücretsiz AI bağlantısı</h3><p>Topluluk tarafından sunulan ücretsiz bir uç nokta kullanılır. Yoğunlukta yavaşlayabilir veya yanıt vermeyebilir.</p></div><span class="settings-badge amber">Deneysel</span></div>
      <div class="field-grid">
        <label class="field"><span>Uç nokta</span><input class="input" id="set-free-endpoint" type="url" value="${escapeAttr(ai.freeEndpoint || '')}" placeholder="https://text.pollinations.ai/openai" /></label>
        <label class="field"><span>Model</span><input class="input" id="set-free-model" type="text" value="${escapeAttr(ai.freeModel || 'openai')}" placeholder="openai" /></label>
      </div>
      <div class="settings-row-actions"><button class="btn primary small-btn" type="button" data-act="save-ai">${icon('check', 14)} Kaydet</button><button class="btn ghost small-btn" type="button" data-act="test-ai">${icon('zap', 14)} Bağlantıyı test et</button></div>
    </section>` : ''}

    ${provider === 'openai' ? `
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>OpenAI / ChatGPT</h3><p>Anahtarınız yalnızca bu cihazda, işletim sistemi kasasında şifreli saklanır. Açık kaynak koda gömülü anahtar yoktur.</p></div>${keys.openai ? '<span class="settings-badge green">Bağlı</span>' : ''}</div>
      <label class="field"><span>API anahtarı ${keys.openai ? '(kayıtlı — değiştirmek için yenisini girin)' : ''}</span><input class="input" id="set-openai-key" type="password" placeholder="sk-…" autocomplete="off" /></label>
      <div class="field-grid">
        <label class="field"><span>Model</span><input class="input" id="set-openai-model" type="text" value="${escapeAttr(ai.openaiModel || 'gpt-4o-mini')}" /></label>
        <label class="field"><span>API tabanı</span><input class="input" id="set-openai-base" type="url" value="${escapeAttr(ai.openaiBaseUrl || 'https://api.openai.com/v1')}" /></label>
      </div>
      <div class="settings-row-actions">
        <button class="btn primary small-btn" type="button" data-act="save-ai-key" data-key="openai">${icon('key', 14)} Anahtarı kaydet</button>
        ${keys.openai ? `<button class="btn ghost small-btn danger-text" type="button" data-act="clear-ai-key" data-key="openai">Anahtarı sil</button>` : ''}
        <button class="btn ghost small-btn" type="button" data-act="test-ai">${icon('zap', 14)} Test et</button>
      </div>
      <div class="settings-note">${icon('external', 13)} Anahtar: <button class="text-btn" type="button" data-act="open-external" data-url="https://platform.openai.com/api-keys">platform.openai.com/api-keys</button></div>
    </section>` : ''}

    ${provider === 'gemini' ? `
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Google Gemini</h3><p>Google AI Studio'dan ücretsiz bir anahtar alıp buraya ekleyebilirsiniz. Anahtar cihazda şifreli saklanır.</p></div>${keys.gemini ? '<span class="settings-badge green">Bağlı</span>' : ''}</div>
      <label class="field"><span>API anahtarı ${keys.gemini ? '(kayıtlı — değiştirmek için yenisini girin)' : ''}</span><input class="input" id="set-gemini-key" type="password" placeholder="AIza…" autocomplete="off" /></label>
      <label class="field"><span>Model</span><input class="input" id="set-gemini-model" type="text" value="${escapeAttr(ai.geminiModel || 'gemini-2.0-flash')}" /></label>
      <div class="settings-row-actions">
        <button class="btn primary small-btn" type="button" data-act="save-ai-key" data-key="gemini">${icon('key', 14)} Anahtarı kaydet</button>
        ${keys.gemini ? `<button class="btn ghost small-btn danger-text" type="button" data-act="clear-ai-key" data-key="gemini">Anahtarı sil</button>` : ''}
        <button class="btn ghost small-btn" type="button" data-act="test-ai">${icon('zap', 14)} Test et</button>
      </div>
      <div class="settings-note">${icon('external', 13)} Anahtar: <button class="text-btn" type="button" data-act="open-external" data-url="https://aistudio.google.com/app/apikey">aistudio.google.com/app/apikey</button></div>
    </section>` : ''}

    ${provider === 'ollama' ? `
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Ollama (yerel)</h3><p>Model tamamen kendi bilgisayarınızda çalışır; hiçbir e-posta dışarı gönderilmez.</p></div></div>
      <div class="field-grid">
        <label class="field"><span>Sunucu adresi</span><input class="input" id="set-ollama-url" type="url" value="${escapeAttr(ai.ollamaUrl || 'http://127.0.0.1:11434')}" /></label>
        <label class="field"><span>Model</span><input class="input" id="set-ollama-model" type="text" value="${escapeAttr(ai.ollamaModel || 'llama3.1')}" /></label>
      </div>
      <div class="settings-row-actions"><button class="btn primary small-btn" type="button" data-act="save-ai">${icon('check', 14)} Kaydet</button><button class="btn ghost small-btn" type="button" data-act="test-ai">${icon('zap', 14)} Test et</button></div>
      <div class="settings-note">${icon('info', 13)} Ollama çalışmıyorsa <button class="text-btn" type="button" data-act="open-external" data-url="https://ollama.com">ollama.com</button> adresinden kurup <code>ollama run llama3.1</code> komutunu çalıştırın.</div>
    </section>` : ''}

    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Gizlilik ve davranış</h3><p>Yapay zekânın hangi verileri göreceğini siz belirleyin.</p></div></div>
      ${toggleRow('set-ai-context', 'E-posta bağlamını paylaş', 'Açıkken seçili e-postanın içeriği özetleme/yanıt için sağlayıcıya gönderilir.', ai.shareEmailContext !== false, 'toggle-ai-context')}
      <div class="settings-note">${icon('shield', 14)} Yerel Ollama dışındaki sağlayıcılarda e-posta içeriği ilgili sağlayıcıya iletilir. Hassas yazışmalarda bağlamı kapatın.</div>
    </section>`;
}

/* --- Updates --- */

function renderUpdateSettingsStatus() {
  const update = state.update || {};
  if (update.status === 'checking') {
    return `<div class="update-status checking"><span class="mini-loader"></span><div><strong>Kontrol ediliyor…</strong><small>GitHub sürümleri sorgulanıyor.</small></div></div>`;
  }
  if (update.status === 'available') {
    return `<div class="update-status available"><span class="update-status-ic">${icon('sparkles', 20)}</span><div><strong>Yeni güncelleme var! v${escapeHtml(update.latestVersion)}</strong><small>${escapeHtml(oneline(update.releaseName || '', 90))}</small></div><button class="btn primary small-btn" type="button" data-act="update-download">${icon('download', 14)} Hemen İndir</button></div>`;
  }
  if (update.status === 'downloading') {
    return `<div class="update-status downloading"><span class="update-status-ic">${icon('download', 20)}</span><div class="update-status-copy"><strong>İndiriliyor… %${Number(update.progress) || 0}</strong><div class="update-progress"><span style="width:${Math.max(2, Number(update.progress) || 0)}%"></span></div><small>${formatBytes(update.downloaded)} / ${update.total ? formatBytes(update.total) : 'hesaplanıyor'}</small></div><button class="btn ghost small-btn" type="button" data-act="update-cancel">İptal</button></div>`;
  }
  if (update.status === 'ready') {
    return `<div class="update-status ready"><span class="update-status-ic">${icon('checkCircle', 20)}</span><div><strong>Güncelleme indirildi</strong><small>${escapeHtml(update.message || 'Kurulum açılıyor. Hesaplarınız korunacak.')}</small></div><button class="btn primary small-btn" type="button" data-act="update-install">${icon('refresh', 14)} Kurulumu aç</button></div>`;
  }
  if (update.status === 'error') {
    return `<div class="update-status error"><span class="update-status-ic">${icon('alert', 20)}</span><div><strong>Güncelleme kontrol edilemedi</strong><small>${escapeHtml(update.error || update.message || 'Bilinmeyen hata')}</small></div><button class="btn ghost small-btn" type="button" data-act="check-updates">Tekrar dene</button></div>`;
  }
  if (update.status === 'disabled') {
    return `<div class="update-status"><span class="update-status-ic">${icon('info', 20)}</span><div><strong>Güncelleme kontrolü kapalı</strong><small>Etkinleştirdiğinizde yeni sürümler otomatik denetlenir.</small></div></div>`;
  }
  if (update.status === 'up-to-date') {
    return `<div class="update-status ok"><span class="update-status-ic">${icon('checkCircle', 20)}</span><div><strong>En son sürümü kullanıyorsunuz</strong><small>v${escapeHtml(state.boot?.version || '1.0.0')} · Güncel</small></div></div>`;
  }
  return `<div class="update-status"><span class="update-status-ic">${icon('download', 20)}</span><div><strong>Güncelleme durumu bilinmiyor</strong><small>Yeni sürümleri denetlemek için “Şimdi kontrol et” düğmesini kullanın.</small></div></div>`;
}

function renderUpdatesSettings() {
  const update = state.settings.update || {};
  return `
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Kurulu sürüm</h3><p>XShezz Mail güncellemeleri uygulama içinden indirilir; profilleriniz ve hesaplarınız korunur.</p></div><span class="settings-badge">v${escapeHtml(state.boot?.version || '1.0.0')}</span></div>
      <div id="update-settings-status">${renderUpdateSettingsStatus()}</div>
      <div class="settings-row-actions">
        <button class="btn primary small-btn" type="button" data-act="check-updates">${icon('refresh', 14)} Şimdi kontrol et</button>
        <button class="btn ghost small-btn" type="button" data-act="open-release">${icon('external', 14)} Sürümleri aç</button>
      </div>
    </section>
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Denetim</h3><p>Otomatik kontrol aralığı ve güncelleme kaynağı.</p></div></div>
      ${toggleRow('set-update-enabled', 'Güncellemeleri denetle', 'Uygulama açılışında ve düzenli aralıklarla yeni sürüm arar.', update.enabled !== false, 'toggle-update-enabled')}
      ${toggleRow('set-update-auto', 'Otomatik kontrol', 'Kapalıyken yalnızca “Şimdi kontrol et” ile ararsınız.', update.autoCheck !== false, 'toggle-update-auto')}
      <div class="field-grid">
        <label class="field"><span>GitHub kullanıcı adı</span><input class="input" id="set-update-owner" type="text" value="${escapeAttr(update.owner || 'xshezz')}" /></label>
        <label class="field"><span>Depo adı</span><input class="input" id="set-update-repo" type="text" value="${escapeAttr(update.repo || 'xshezz-mail')}" /></label>
      </div>
      <label class="field"><span>Özel güncelleme manifest adresi (isteğe bağlı)</span><input class="input" id="set-update-manifest" type="url" value="${escapeAttr(update.manifestUrl || '')}" placeholder="https://ornek.com/xshezz-mail/latest.json" /></label>
      <div class="settings-row-actions"><button class="btn primary small-btn" type="button" data-act="save-update-config">${icon('check', 14)} Kaydet</button></div>
      <div class="settings-note">${icon('info', 14)} Manifest boşsa GitHub Releases API kullanılır. İndirme yalnızca HTTPS üzerinden yapılır; kurulum sonrası uygulama hesaplarınızı koruyarak yeniden açılır.</div>
    </section>`;
}

/* --- Web panel --- */

function renderWebSettings() {
  const web = state.settings.web || {};
  const info = state.web || { running: false, url: '', token: web.token };
  return `
    <div class="settings-intro">
      <p>Web paneli, aynı ağdaki bir tarayıcıdan hesaplarınızı, klasörlerinizi ve e-postalarınızı yönetmenizi sağlar. Panel bu bilgisayarda çalışır; internete açılmaz.</p>
    </div>
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Yerel web paneli</h3><p>${info.running ? 'Şu anda çalışıyor.' : 'Kapalı.'}</p></div><span class="settings-badge ${info.running ? 'green' : ''}">${info.running ? 'Çalışıyor' : 'Kapalı'}</span></div>
      ${toggleRow('set-web-enabled', 'Web panelini etkinleştir', 'Tarayıcıdan erişim için yerel bir HTTP sunucusu başlatır.', web.enabled === true, 'toggle-web-enabled')}
      ${toggleRow('set-web-lan', 'Yerel ağa aç', 'Aynı Wi-Fi ağındaki diğer cihazlar bağlanabilir. Güvenli olmayan ağlarda kapatın.', web.bindLan === true, 'toggle-web-lan')}
      <div class="field-grid">
        <label class="field"><span>Bağlantı noktası</span><input class="input" id="set-web-port" type="number" min="1024" max="65535" value="${Number(web.port) || 4377}" /></label>
        <label class="field"><span>Panel adresi</span><input class="input" id="web-url-display" type="text" readonly value="${escapeAttr(info.url || `http://127.0.0.1:${Number(web.port) || 4377}/`)}" /></label>
      </div>
      <div class="token-box">
        <span class="token-label">${icon('key', 13)} Erişim belirteci</span>
        <code id="web-token">${escapeHtml(web.token || '')}</code>
        <button class="icon-btn small" type="button" title="Kopyala" data-act="copy-web-token">${icon('copy', 14)}</button>
        <button class="icon-btn small" type="button" title="Yenile" data-act="regenerate-web-token">${icon('refresh', 14)}</button>
      </div>
      <div class="settings-row-actions">
        <button class="btn primary small-btn" type="button" data-act="save-web">${icon('check', 14)} Kaydet & yeniden başlat</button>
        <button class="btn ghost small-btn" type="button" data-act="open-web-panel" ${info.running ? '' : 'disabled'}>${icon('external', 14)} Paneli aç</button>
      </div>
      <div class="settings-note">${icon('lock', 14)} Belirteç olmadan API'ye erişilemez. Paneli yalnızca güvendiğiniz cihazlarda kullanın; belirteci kimseyle paylaşmayın.</div>
    </section>`;
}

/* --- Privacy --- */

function renderPrivacySettings() {
  const privacy = state.settings.privacy || {};
  return `
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Veri ve güvenlik</h3><p>Parolalar ve API anahtarları JSON veritabanında tutulmaz; işletim sisteminin şifreli kasasında saklanır.</p></div></div>
      ${toggleRow('set-remote-images', 'Uzak görselleri otomatik yükle', 'Kapalıyken e-postalardaki takip pikselleri engellenir. Gerekli olduğunda tek tıkla yüklenir.', privacy.loadRemoteImages === true, 'toggle-remote-images')}
      <div class="settings-info-list">
        <div class="settings-info-row"><span>${icon('database', 16)}</span><div><strong>Veri klasörü</strong><small>${escapeHtml(state.boot?.dataDir || '')}</small></div><button class="btn ghost small-btn" type="button" data-act="open-data-folder">Aç</button></div>
        <div class="settings-info-row"><span>${icon('lock', 16)}</span><div><strong>Güvenli depolama</strong><small>${state.secureStorage ? 'Etkin — parolalar işletim sistemi kasasında şifreli.' : 'Sistem kasası kullanılamıyor; parolalar yerel olarak kodlanır. Dikkatli olun.'}</small></div><span class="settings-badge ${state.secureStorage ? 'green' : 'amber'}">${state.secureStorage ? 'Etkin' : 'Sınırlı'}</span></div>
      </div>
      <div class="settings-row-actions">
        <button class="btn ghost small-btn" type="button" data-act="export-data">${icon('download', 14)} Verileri dışa aktar</button>
      </div>
      <div class="settings-note">${icon('alert', 14)} Dışa aktarılan JSON yedeğinde parolalar ve API anahtarları <strong>bulunmaz</strong>. Yeni cihazda hesapları yeniden bağlamanız gerekir.</div>
    </section>
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Yerel e-posta köprüsü</h3><p>Yerel XShezz kimliğiniz cihazda saklanır. Gerçek dünyaya e-posta teslimi için kendi alan adınızda MX/SMTP altyapısı gerekir.</p></div></div>
      <div class="settings-note">${icon('info', 14)} <strong>@mail.xshezz.com</strong> adresleri bu uygulamada yerel kimlik olarak çalışır. Başka bir sunucuya teslim ancak sizin yapılandıracağınız bir SMTP geçidi ile mümkündür.</div>
    </section>`;
}

/* --- About --- */

function renderAboutSettings() {
  return `
    <div class="about-hero">
      <div class="about-logo">${currentLogo(92)}</div>
      <h2>${escapeHtml(state.settings?.appName || 'XShezz Mail')}</h2>
      <p class="about-tagline">Açık kaynak, camsı tasarımlı, çok profilli e-posta istemcisi.</p>
      <div class="about-badges">
        <span class="settings-badge">v${escapeHtml(state.boot?.version || '1.0.0')}</span>
        <span class="settings-badge green">MIT Lisansı</span>
        <span class="settings-badge">${escapeHtml(state.platform === 'darwin' ? 'macOS' : state.platform === 'linux' ? 'Linux' : 'Windows')} · ${escapeHtml(state.boot?.arch || 'x64')}</span>
      </div>
      <div class="about-actions">
        <button class="btn primary" type="button" data-act="open-external" data-url="https://github.com/xshezz/xshezz-mail">${icon('github', 16)} GitHub deposu</button>
        <button class="btn ghost" type="button" data-act="open-external" data-url="https://github.com/xshezz/xshezz-mail/releases">${icon('download', 16)} Sürümler</button>
        <button class="btn ghost" type="button" data-act="open-external" data-url="https://github.com/xshezz/xshezz-mail/issues">${icon('message', 16)} Geri bildirim</button>
      </div>
    </div>
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Neler var?</h3><p>Uygulamanın öne çıkan yetenekleri.</p></div></div>
      <div class="about-feature-grid">
        <div class="about-feature">${icon('inbox', 19)}<strong>Birleşik gelen kutusu</strong><p>Gmail, Outlook, Yandex, iCloud, Yahoo, Proton ve özel IMAP hesapları.</p></div>
        <div class="about-feature">${icon('users', 19)}<strong>Çoklu profil</strong><p>Her profil için ayrı hesaplar, klasörler ve görünüm.</p></div>
        <div class="about-feature">${icon('sparkles', 19)}<strong>AI asistan</strong><p>Özetleme, yanıt taslağı ve doğal dille e-posta yönetimi.</p></div>
        <div class="about-feature">${icon('palette', 19)}<strong>Tam özelleştirme</strong><p>Tema, cam yoğunluğu, vurgu rengi, duvar kağıdı ve simge.</p></div>
        <div class="about-feature">${icon('globe', 19)}<strong>Web paneli</strong><p>Tarayıcıdan güvenli belirteçle hesap ve e-posta yönetimi.</p></div>
        <div class="about-feature">${icon('download', 19)}<strong>Uygulama içi güncelleme</strong><p>Yeni sürümü indirin; hesaplarınız korunarak yeniden açılır.</p></div>
      </div>
    </section>
    <section class="settings-card">
      <div class="settings-card-head"><div><h3>Teşekkürler</h3><p>Bu uygulama şu açık kaynak projelerin üzerine kuruludur.</p></div></div>
      <div class="credits-list">
        <span>Electron</span><span>ImapFlow</span><span>Nodemailer</span><span>Mailparser</span><span>sanitize-html</span><span>smtp-server</span>
      </div>
      <div class="settings-note">${icon('github', 14)} Kaynak kodu <button class="text-btn" type="button" data-act="open-external" data-url="https://github.com/xshezz/xshezz-mail">github.com/xshezz/xshezz-mail</button> adresinde MIT lisansıyla yayınlanır. Katkılar memnuniyetle karşılanır.</div>
    </section>`;
}

/* ---------- Settings control binding ---------- */

function bindSettingsControls() {
  const glass = $('#set-glass');
  if (glass) {
    glass.addEventListener('input', () => {
      const value = Number(glass.value);
      state.settings.theme.glass = value;
      const out = $('#set-glass-out');
      if (out) out.textContent = value + '%';
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { glass: value } });
    });
  }
  const radius = $('#set-radius');
  if (radius) {
    radius.addEventListener('input', () => {
      const value = Number(radius.value);
      state.settings.theme.radius = value;
      const out = $('#set-radius-out');
      if (out) out.textContent = value + 'px';
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { radius: value } });
    });
  }
  const fontScale = $('#set-fontscale');
  if (fontScale) {
    fontScale.addEventListener('input', () => {
      const value = Number(fontScale.value) / 100;
      state.settings.theme.fontScale = value;
      const out = $('#set-fontscale-out');
      if (out) out.textContent = fontScale.value + '%';
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { fontScale: value } });
    });
  }
  const accentPicker = $('#accent-picker');
  if (accentPicker) {
    accentPicker.addEventListener('input', () => {
      const color = accentPicker.value;
      state.settings.theme.accent = color;
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { accent: color } });
      $$('.accent-swatch').forEach((node) => node.classList.toggle('active', node.dataset.color === color));
    });
  }
  const accent2Picker = $('#accent2-picker');
  if (accent2Picker) {
    accent2Picker.addEventListener('input', () => {
      const color = accent2Picker.value;
      state.settings.theme.accent2 = color;
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { accent2: color } });
    });
  }
  const appName = $('#set-appname');
  if (appName) {
    appName.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        saveAppName();
      }
    });
  }
}

async function saveAppName() {
  const input = $('#set-appname');
  if (!input) return;
  const name = input.value.trim() || 'XShezz Mail';
  try {
    await saveSettings({ appName: name });
    toast('Uygulama adı güncellendi.', 'success', 2000);
    renderSettings();
  } catch {
    /* toast already shown */
  }
}

async function pickLogo() {
  try {
    const result = await invoke(api.chooseImage, 'logo');
    if (!result?.dataUrl) return;
    state.settings.logoDataUrl = result.dataUrl;
    await saveSettings({ logoDataUrl: result.dataUrl });
    applyAppearance();
    renderSettings();
    toast('Uygulama simgesi güncellendi.', 'success');
  } catch (err) {
    toast('Simge seçilemedi: ' + err.message, 'error');
  }
}

async function resetLogo() {
  state.settings.logoDataUrl = '';
  await saveSettings({ logoDataUrl: '' });
  applyAppearance();
  renderSettings();
  toast('Varsayılan logo geri yüklendi.', 'success');
}

async function pickWallpaper() {
  try {
    const result = await invoke(api.chooseImage, 'wallpaper');
    if (!result?.dataUrl) return;
    state.settings.customWallpaperDataUrl = result.dataUrl;
    state.settings.theme.wallpaper = 'custom';
    await saveSettings({ customWallpaperDataUrl: result.dataUrl, theme: { wallpaper: 'custom' } });
    applyAppearance();
    renderSettings();
    toast('Özel arka plan uygulandı.', 'success');
  } catch (err) {
    toast('Arka plan seçilemedi: ' + err.message, 'error');
  }
}

function toggleAIContext(value) {
  state.ai.contextEnabled = value;
  saveSettings({ ai: { shareEmailContext: value } }).catch(() => {});
  renderAI();
}

function setAIProvider(provider) {
  state.settings.ai.provider = provider;
  saveSettings({ ai: { provider } }, 'AI sağlayıcısı: ' + provider).catch(() => {});
  renderSettings();
}

async function saveAIKey(key) {
  const input = key === 'openai' ? $('#set-openai-key') : $('#set-gemini-key');
  const value = input?.value.trim() || '';
  if (!value) {
    toast('Önce API anahtarını girin.', 'warning');
    input?.focus();
    return;
  }
  try {
    const result = await invoke(api.settings.setSecret, key, value);
    state.secretFlags = result.secretFlags || state.secretFlags;
    if (result.ai) state.aiStatus = result.ai;
    await saveAIProviderFields();
    renderSettings();
    renderAIStatus();
    toast('API anahtarı güvenli şekilde kaydedildi.', 'success');
  } catch (err) {
    toast('Anahtar kaydedilemedi: ' + err.message, 'error');
  }
}

async function clearAIKey(key) {
  const ok = await confirmDialog({
    title: 'API anahtarı silinsin mi?',
    message: 'Kayıtlı anahtar bu cihazdan kaldırılacak. Yerleşik ücretsiz moda geçebilirsiniz.',
    confirmText: 'Sil',
    danger: true
  });
  if (!ok) return;
  try {
    const result = await invoke(api.settings.clearSecret, key);
    state.secretFlags = result.secretFlags || state.secretFlags;
    if (result.ai) state.aiStatus = result.ai;
    renderSettings();
    renderAIStatus();
    toast('Anahtar silindi.', 'success');
  } catch (err) {
    toast('Anahtar silinemedi: ' + err.message, 'error');
  }
}

async function saveAIProviderFields() {
  const provider = state.settings.ai.provider;
  const patch = { ai: {} };
  if (provider === 'free') {
    patch.ai.freeEndpoint = $('#set-free-endpoint')?.value.trim() || 'https://text.pollinations.ai/openai';
    patch.ai.freeModel = $('#set-free-model')?.value.trim() || 'openai';
  } else if (provider === 'openai') {
    patch.ai.openaiModel = $('#set-openai-model')?.value.trim() || 'gpt-4o-mini';
    patch.ai.openaiBaseUrl = $('#set-openai-base')?.value.trim() || 'https://api.openai.com/v1';
  } else if (provider === 'gemini') {
    patch.ai.geminiModel = $('#set-gemini-model')?.value.trim() || 'gemini-2.0-flash';
  } else if (provider === 'ollama') {
    patch.ai.ollamaUrl = $('#set-ollama-url')?.value.trim() || 'http://127.0.0.1:11434';
    patch.ai.ollamaModel = $('#set-ollama-model')?.value.trim() || 'llama3.1';
  }
  return saveSettings(patch, 'AI ayarları kaydedildi.');
}

async function testAI() {
  const buttons = $$('[data-act="test-ai"]');
  buttons.forEach((button) => {
    button.disabled = true;
  });
  try {
    await saveAIProviderFields();
    toast('AI bağlantısı test ediliyor…', 'info', 2000);
    const result = await invoke(api.ai.test);
    state.aiStatus = await invoke(api.ai.status).catch(() => state.aiStatus);
    renderAIStatus();
    renderSidebar();
    toast('AI bağlantısı başarılı: ' + oneline(result.text || 'yanıt alındı', 60), 'success', 4200);
  } catch (err) {
    toast('AI testi başarısız: ' + err.message, 'error', 7000);
  } finally {
    buttons.forEach((button) => {
      button.disabled = false;
    });
  }
}

async function saveUpdateConfig() {
  const patch = {
    update: {
      enabled: $('#set-update-enabled')?.checked !== false,
      autoCheck: $('#set-update-auto')?.checked !== false,
      owner: $('#set-update-owner')?.value.trim() || 'xshezz',
      repo: $('#set-update-repo')?.value.trim() || 'xshezz-mail',
      manifestUrl: $('#set-update-manifest')?.value.trim() || ''
    }
  };
  await saveSettings(patch, 'Güncelleme ayarları kaydedildi.');
  renderSettings();
}

async function saveWebConfig() {
  const patch = {
    web: {
      enabled: $('#set-web-enabled')?.checked === true,
      bindLan: $('#set-web-lan')?.checked === true,
      port: Number($('#set-web-port')?.value) || 4377
    }
  };
  try {
    const result = await saveSettings(patch);
    if (result?.web) state.web = result.web;
    renderSettings();
    toast(result?.web?.running ? 'Web paneli çalışıyor: ' + result.web.url : 'Web paneli ayarları kaydedildi.', 'success', 3800);
  } catch (err) {
    toast('Web paneli başlatılamadı: ' + err.message, 'error', 6000);
  }
}

async function regenerateWebToken() {
  const ok = await confirmDialog({
    title: 'Erişim belirteci yenilensin mi?',
    message: 'Açık paneller ve bağlı tarayıcılar yeni belirteci girene kadar erişimini kaybeder.',
    confirmText: 'Yenile'
  });
  if (!ok) return;
  try {
    const info = await invoke(api.web.regenerateToken);
    state.web = info;
    state.settings.web.token = info.token;
    renderSettings();
    toast('Yeni erişim belirteci oluşturuldu.', 'success');
  } catch (err) {
    toast('Belirteç yenilenemedi: ' + err.message, 'error');
  }
}

async function testAccountById(id) {
  const account = state.accounts.find((a) => a.id === id);
  if (!account) return;
  try {
    toast('Bağlantı test ediliyor…', 'info', 2000);
    const result = await invoke(api.accounts.test, { draft: account });
    toast(result?.result?.local ? 'Yerel kimlik hazır.' : 'Bağlantı başarılı: IMAP ve SMTP yanıt verdi.', 'success', 4200);
  } catch (err) {
    toast('Bağlantı başarısız: ' + err.message, 'error', 6500);
  }
}

/* ---------- Account editor ---------- */

const PROVIDER_ICON = {
  xshezz: 'at',
  gmail: 'mail',
  outlook: 'mail',
  yandex: 'mail',
  icloud: 'mail',
  yahoo: 'mail',
  proton: 'shield',
  custom: 'server'
};

function newAccountDraft(provider = 'xshezz') {
  return {
    provider,
    email: '',
    name: '',
    username: '',
    password: '',
    signatureHtml: '',
    appendSent: false,
    localStoreOnly: provider === 'xshezz',
    imap: { host: '', port: 993, secure: true, allowSelfSigned: false },
    smtp: { host: '', port: 465, secure: true, allowSelfSigned: false },
    showAdvanced: provider === 'custom',
    testing: false,
    testResult: '',
    error: ''
  };
}

function openAccountEditor({ id = null, provider = null } = {}) {
  if (state.compose) {
    toast('Önce açık taslağı kapatın.', 'warning');
    return;
  }
  if (id) {
    const account = state.accounts.find((a) => a.id === id);
    if (!account) return;
    state.accountEditor = {
      id: account.id,
      provider: account.provider,
      email: account.email,
      name: account.name,
      username: account.username,
      password: '',
      signatureHtml: account.signatureHtml || '',
      appendSent: Boolean(account.appendSent),
      localStoreOnly: account.localStoreOnly !== false,
      imap: { allowSelfSigned: false, ...(account.imap || {}) },
      smtp: { allowSelfSigned: false, ...(account.smtp || {}) },
      showAdvanced: account.provider === 'custom' || Boolean(account.imap?.allowSelfSigned),
      testing: false,
      testResult: '',
      error: '',
      hasPassword: account.hasPassword
    };
  } else {
    state.accountEditor = {
      id: null,
      ...newAccountDraft(provider || 'xshezz'),
      hasPassword: false
    };
  }
  renderAccountEditor();
}

function closeAccountEditor() {
  state.accountEditor = null;
  const root = $('#modal-root');
  if (root && !state.compose) root.innerHTML = '';
}

function accountProviderPreset(providerId) {
  return state.providersById[providerId] || null;
}

function applyProviderPreset(providerId) {
  const editor = state.accountEditor;
  if (!editor) return;
  editor.provider = providerId;
  const preset = accountProviderPreset(providerId);
  if (preset && providerId !== 'custom') {
    editor.imap = { ...editor.imap, ...(preset.imap || {}) };
    editor.smtp = { ...editor.smtp, ...(preset.smtp || {}) };
  }
  editor.localStoreOnly = providerId === 'xshezz';
  renderAccountEditor();
}

function readAccountEditorInputs() {
  const editor = state.accountEditor;
  if (!editor) return;
  editor.email = $('#acc-email')?.value.trim() || '';
  editor.name = $('#acc-name')?.value.trim() || '';
  editor.username = $('#acc-username')?.value.trim() || '';
  editor.password = $('#acc-password')?.value || '';
  editor.signatureHtml = $('#acc-signature')?.value || '';
  editor.imap.host = $('#acc-imap-host')?.value.trim() || '';
  editor.imap.port = Number($('#acc-imap-port')?.value) || 993;
  editor.imap.secure = $('#acc-imap-secure')?.checked !== false;
  editor.imap.allowSelfSigned = $('#acc-imap-selfsigned')?.checked === true;
  editor.smtp.host = $('#acc-smtp-host')?.value.trim() || '';
  editor.smtp.port = Number($('#acc-smtp-port')?.value) || 465;
  editor.smtp.secure = $('#acc-smtp-secure')?.checked !== false;
  editor.smtp.allowSelfSigned = $('#acc-smtp-selfsigned')?.checked === true;
  editor.appendSent = $('#acc-append-sent')?.checked === true;
}

function renderAccountEditor() {
  const editor = state.accountEditor;
  if (!editor) return;
  const preset = accountProviderPreset(editor.provider);
  const isLocal = editor.provider === 'xshezz';
  const isEdit = Boolean(editor.id);
  const editorRoot = $('#modal-root');
  if (!editorRoot) return;
  editorRoot.innerHTML = `
    <div class="modal-backdrop" id="account-backdrop">
      <div class="account-modal glass" role="dialog" aria-modal="true" aria-label="Hesap ekle">
        <header class="compose-head">
          <div class="compose-title">
            <span class="compose-mark">${icon('at', 19)}</span>
            <div><strong>${isEdit ? 'Hesabı düzenle' : 'Hesap ekle'}</strong><small>${isLocal ? 'Yerel XShezz kimliği' : 'IMAP + SMTP bağlantısı'}</small></div>
          </div>
          <button class="icon-btn" type="button" title="Kapat" data-act="close-account-editor">${icon('x', 18)}</button>
        </header>

        <div class="provider-picker">
          ${state.providers.map(
            (provider) => `
            <button class="provider-chip ${editor.provider === provider.id ? 'active' : ''}" type="button" style="--pcolor:${escapeAttr(provider.color || '#8b9dff')}" data-act="account-provider" data-provider="${escapeAttr(provider.id)}" title="${escapeAttr(provider.hint || '')}">
              <span class="provider-chip-ic">${icon(PROVIDER_ICON[provider.id] || 'mail', 16)}</span>
              <span>${escapeHtml(provider.label)}</span>
            </button>`
          ).join('')}
        </div>

        <div class="account-form">
          ${preset?.hint ? `<div class="account-hint">${icon('info', 14)} <span>${escapeHtml(preset.hint)}</span>${preset.help ? `<button class="text-btn" type="button" data-act="open-external" data-url="${escapeAttr(preset.help)}">Yardım</button>` : ''}</div>` : ''}

          <div class="field-grid">
            <label class="field">
              <span>${isLocal ? 'Yerel e-posta adresi' : 'E-posta adresi'}</span>
              <input class="input" id="acc-email" type="email" value="${escapeAttr(editor.email)}" placeholder="${isLocal ? 'kullanici@mail.xshezz.com' : 'ornek@gmail.com'}" autocomplete="off" spellcheck="false" />
              ${isLocal ? `<small class="field-hint">Yerel kimlikler cihazda saklanır. Adres @mail.xshezz.com ile bitmelidir.</small>` : ''}
            </label>
            <label class="field">
              <span>Görünen ad</span>
              <input class="input" id="acc-name" type="text" value="${escapeAttr(editor.name)}" placeholder="Adınız veya hesap etiketi" />
            </label>
          </div>

          ${isLocal ? `
          <label class="settings-row account-local-row">
            <div class="settings-row-copy"><strong>Yalnızca cihazda sakla</strong><small>Açıkken ağa hiçbir şey gönderilmez; mesajlar yerel klasörlerde tutulur.</small></div>
            <label class="switch"><input type="checkbox" id="acc-local-only" ${editor.localStoreOnly ? 'checked' : ''} /><span></span></label>
          </label>` : ''}

          <div class="field-grid">
            <label class="field">
              <span>Kullanıcı adı</span>
              <input class="input" id="acc-username" type="text" value="${escapeAttr(editor.username)}" placeholder="Genellikle e-posta adresiyle aynı" autocomplete="off" />
            </label>
            <label class="field">
              <span>Parola / uygulama şifresi ${isEdit && editor.hasPassword ? '(kayıtlı — boş bırakılırsa korunur)' : ''}</span>
              <input class="input" id="acc-password" type="password" value="" placeholder="${isEdit ? '••••••••' : 'Uygulama şifresi'}" autocomplete="new-password" />
            </label>
          </div>

          <details class="advanced-details" ${editor.showAdvanced ? 'open' : ''} id="account-advanced">
            <summary>${icon('server', 15)} Gelişmiş sunucu ayarları</summary>
            <div class="advanced-body">
              <div class="server-grid">
                <div class="server-block">
                  <h4>${icon('inbox', 14)} IMAP (gelen)</h4>
                  <label class="field"><span>Sunucu</span><input class="input" id="acc-imap-host" type="text" value="${escapeAttr(editor.imap.host || '')}" placeholder="imap.ornek.com" spellcheck="false" /></label>
                  <div class="field-grid tight">
                    <label class="field"><span>Port</span><input class="input" id="acc-imap-port" type="number" value="${Number(editor.imap.port) || 993}" /></label>
                    <label class="check-field"><input type="checkbox" id="acc-imap-secure" ${editor.imap.secure !== false ? 'checked' : ''} /><span>TLS/SSL</span></label>
                  </div>
                </div>
                <div class="server-block">
                  <h4>${icon('send', 14)} SMTP (giden)</h4>
                  <label class="field"><span>Sunucu</span><input class="input" id="acc-smtp-host" type="text" value="${escapeAttr(editor.smtp.host || '')}" placeholder="smtp.ornek.com" spellcheck="false" /></label>
                  <div class="field-grid tight">
                    <label class="field"><span>Port</span><input class="input" id="acc-smtp-port" type="number" value="${Number(editor.smtp.port) || 465}" /></label>
                    <label class="check-field"><input type="checkbox" id="acc-smtp-secure" ${editor.smtp.secure !== false ? 'checked' : ''} /><span>TLS/SSL</span></label>
                  </div>
                </div>
              </div>
              <div class="advanced-toggles">
                <label class="check-field"><input type="checkbox" id="acc-imap-selfsigned" ${editor.imap.allowSelfSigned ? 'checked' : ''} /><span>IMAP kendinden imzalı sertifikaya izin ver</span></label>
                <label class="check-field"><input type="checkbox" id="acc-smtp-selfsigned" ${editor.smtp.allowSelfSigned ? 'checked' : ''} /><span>SMTP kendinden imzalı sertifikaya izin ver</span></label>
                <label class="check-field"><input type="checkbox" id="acc-append-sent" ${editor.appendSent ? 'checked' : ''} /><span>Gönderilen kopyasını sunucuya ekle</span></label>
              </div>
            </div>
          </details>

          <label class="field">
            <span>İmza (isteğe bağlı)</span>
            <textarea class="input textarea" id="acc-signature" rows="2" placeholder="— Adınız">${escapeHtml(editor.signatureHtml || '')}</textarea>
          </label>

          <div class="account-test-line" id="account-test-line">
            ${editor.testResult ? `<span class="test-ok">${icon('checkCircle', 14)} ${escapeHtml(editor.testResult)}</span>` : ''}
            ${editor.error ? `<span class="test-error">${icon('alert', 14)} ${escapeHtml(editor.error)}</span>` : ''}
          </div>
        </div>

        <footer class="compose-foot">
          <button class="btn ghost small-btn" type="button" data-act="test-account-editor" ${editor.testing ? 'disabled' : ''}>
            ${editor.testing ? '<span class="mini-loader"></span> Test ediliyor…' : `${icon('zap', 14)} Bağlantıyı test et`}
          </button>
          <span class="compose-spacer"></span>
          <button class="btn ghost small-btn" type="button" data-act="close-account-editor">Vazgeç</button>
          <button class="btn primary" type="button" data-act="save-account-editor" id="account-save-btn">${icon('check', 15)} ${isEdit ? 'Değişiklikleri kaydet' : 'Hesabı ekle'}</button>
        </footer>
      </div>
    </div>`;

  $('#account-backdrop')?.addEventListener('mousedown', (event) => {
    if (event.target.id === 'account-backdrop') closeAccountEditor();
  });
  $('#account-advanced')?.addEventListener('toggle', (event) => {
    if (state.accountEditor) state.accountEditor.showAdvanced = event.target.open;
  });
  for (const id of ['acc-imap-secure']) {
    const node = document.getElementById(id);
    const port = $('#acc-imap-port');
    if (node && port) {
      node.addEventListener('change', () => {
        port.value = node.checked ? 993 : 143;
        if (state.accountEditor) state.accountEditor.imap.port = Number(port.value);
      });
    }
  }
  const smtpSecure = $('#acc-smtp-secure');
  if (smtpSecure) {
    smtpSecure.addEventListener('change', () => {
      const port = $('#acc-smtp-port');
      if (port) {
        port.value = smtpSecure.checked ? 465 : 587;
        if (state.accountEditor) state.accountEditor.smtp.port = Number(port.value);
      }
    });
  }
  const email = $('#acc-email');
  if (email && isLocal) {
    email.addEventListener('blur', () => {
      if (!state.accountEditor) return;
      const value = email.value.trim();
      if (value && !value.includes('@')) {
        email.value = `${value}@mail.xshezz.com`;
        state.accountEditor.email = email.value;
      }
    });
  }
}

async function testAccountEditor() {
  const editor = state.accountEditor;
  if (!editor) return;
  readAccountEditorInputs();
  editor.testing = true;
  editor.error = '';
  editor.testResult = '';
  renderAccountEditor();
  try {
    const draft = {
      provider: editor.provider,
      email: editor.email || (editor.username ? `${editor.username}@mail.xshezz.com` : ''),
      name: editor.name || editor.username || 'Test',
      username: editor.username || editor.email,
      imap: editor.imap,
      smtp: editor.smtp,
      localStoreOnly: editor.localStoreOnly
    };
    let password = editor.password;
    if (!password && editor.id) {
      const existing = state.accounts.find((a) => a.id === editor.id);
      if (existing?.hasPassword) password = '__stored__';
    }
    const result = await invoke(api.accounts.test, {
      draft: { ...draft, id: editor.id || undefined },
      password: password === '__stored__' ? '' : password
    });
    if (state.accountEditor) {
      state.accountEditor.testing = false;
      state.accountEditor.testResult = result?.result?.local
        ? 'Yerel kimlik hazır.'
        : 'IMAP ve SMTP bağlantısı başarılı.';
      if (editor.password === state.accountEditor.password) state.accountEditor.password = editor.password;
      renderAccountEditor();
    }
  } catch (err) {
    if (state.accountEditor) {
      state.accountEditor.testing = false;
      state.accountEditor.error = err.message;
      state.accountEditor.password = editor.password;
      renderAccountEditor();
    }
  }
}

async function saveAccountEditor() {
  const editor = state.accountEditor;
  if (!editor) return;
  readAccountEditorInputs();
  let email = editor.email.trim();
  if (!email && editor.provider === 'xshezz' && editor.username) email = `${editor.username}@mail.xshezz.com`;
  if (editor.provider === 'xshezz' && !email.includes('@')) email = `${email}@mail.xshezz.com`.replace(/^@/, '');
  if (!email) {
    editor.error = 'E-posta adresi gerekli.';
    renderAccountEditor();
    return;
  }
  if (editor.provider === 'xshezz' && !/@mail\.xshezz\.com$/i.test(email)) {
    editor.error = 'Yerel adres @mail.xshezz.com ile bitmelidir.';
    renderAccountEditor();
    return;
  }
  if (!editor.localStoreOnly && editor.provider !== 'xshezz' && !editor.imap.host) {
    editor.error = 'Sunucu hesabı için IMAP adresi gerekli.';
    renderAccountEditor();
    return;
  }
  if (!editor.id && !editor.password && !(editor.provider === 'xshezz' && editor.localStoreOnly)) {
    editor.error = 'Parola veya uygulama şifresi girin.';
    renderAccountEditor();
    return;
  }
  const payload = {
    provider: editor.provider,
    profileId: editor.profileId || state.activeProfileId,
    email,
    name: editor.name || email.split('@')[0],
    username: editor.username || email,
    password: editor.password || undefined,
    imap: editor.imap,
    smtp: editor.smtp,
    signatureHtml: editor.signatureHtml,
    appendSent: editor.appendSent,
    localStoreOnly: editor.provider === 'xshezz' ? editor.localStoreOnly : false
  };
  const saveBtn = $('#account-save-btn');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="mini-loader light"></span> Kaydediliyor…';
  }
  try {
    let result;
    if (editor.id) result = await invoke(api.accounts.update, { id: editor.id, patch: payload });
    else result = await invoke(api.accounts.add, payload);
    if (result?.state) applyPublicState(result.state);
    const accountId = result?.account?.id || editor.id;
    if (accountId) {
      state.activeAccountId = accountId;
      localStorage.setItem('xs.account.' + state.activeProfileId, accountId);
    }
    state.accountEditor = null;
    const root = $('#modal-root');
    if (root) root.innerHTML = '';
    toast(editor.id ? 'Hesap güncellendi.' : 'Hesap eklendi.', 'success');
    renderAll();
    if (state.settingsOpen) renderSettings();
    if (accountId) {
      await loadFolders();
      if (state.folderPath) await loadMessages();
    }
  } catch (err) {
    if (state.accountEditor) {
      state.accountEditor.error = err.message;
      renderAccountEditor();
    }
    toast('Hesap kaydedilemedi: ' + err.message, 'error', 5500);
  }
}

async function deleteAccountById(id) {
  const account = state.accounts.find((a) => a.id === id);
  if (!account) return;
  const ok = await confirmDialog({
    title: 'Hesap kaldırılsın mı?',
    message: `“${account.email}” hesabı bu profilden kaldırılacak. Sunucudaki e-postalarınız silinmez; yalnızca uygulama bağlantısı sonlanır.`,
    confirmText: 'Kaldır',
    danger: true
  });
  if (!ok) return;
  try {
    const result = await invoke(api.accounts.remove, id);
    if (result?.state) applyPublicState(result.state);
    state.activeAccountId = null;
    state.folders = [];
    state.messages = [];
    state.currentMessage = null;
    state.activeUid = null;
    const accounts = profileAccounts();
    state.activeAccountId = accounts[0]?.id || null;
    toast('Hesap kaldırıldı.', 'success');
    renderAll();
    if (state.settingsOpen) renderSettings();
    if (state.activeAccountId) {
      await loadFolders();
      if (state.folderPath) await loadMessages();
    }
  } catch (err) {
    toast('Hesap kaldırılamadı: ' + err.message, 'error');
  }
}

/* ---------- Profile editor ---------- */

function openProfileModal(id = null, preset = {}) {
  if (id) {
    const profile = state.profiles.find((p) => p.id === id);
    if (!profile) return;
    state.profileEditor = { id, name: profile.name, emoji: profile.emoji || '✨', color: profile.color || '#8b9dff' };
  } else {
    state.profileEditor = {
      id: null,
      name: preset.name || 'Yeni profil',
      emoji: preset.emoji || '✨',
      color: preset.color || ACCENTS[(state.profiles.length * 2) % ACCENTS.length]
    };
  }
  renderProfileModal();
}

function closeProfileModal() {
  state.profileEditor = null;
  const root = $('#modal-root');
  if (root && !state.compose) root.innerHTML = '';
}

function renderProfileModal() {
  const editor = state.profileEditor;
  if (!editor) return;
  const root = $('#modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="profile-backdrop">
      <div class="profile-modal glass" role="dialog" aria-modal="true" aria-label="Profil düzenle">
        <header class="compose-head">
          <div class="compose-title">
            <span class="compose-mark">${icon('users', 19)}</span>
            <div><strong>${editor.id ? 'Profili düzenle' : 'Yeni profil'}</strong><small>Hesapları ve görünümü ayırın</small></div>
          </div>
          <button class="icon-btn" type="button" title="Kapat" data-act="close-profile-modal">${icon('x', 18)}</button>
        </header>
        <div class="profile-form">
          <div class="profile-preview">
            <span class="profile-avatar xl" id="profile-preview-avatar" style="--pcolor:${escapeAttr(editor.color)}">${escapeHtml(editor.emoji)}</span>
            <div><strong id="profile-preview-name">${escapeHtml(editor.name || 'Profil')}</strong><small>Uygulama profili</small></div>
          </div>
          <label class="field"><span>Profil adı</span><input class="input" id="profile-name" type="text" maxlength="40" value="${escapeAttr(editor.name)}" placeholder="Örn. İş, Kişisel, Deneysel" /></label>
          <div class="field"><span>Simge</span>
            <div class="emoji-grid" id="emoji-grid">
              ${EMOJIS.map((emoji) => `<button class="emoji-btn ${editor.emoji === emoji ? 'active' : ''}" type="button" data-act="profile-emoji" data-emoji="${emoji}">${emoji}</button>`).join('')}
            </div>
          </div>
          <div class="field"><span>Renk</span>
            <div class="accent-swatches small-swatches">
              ${ACCENTS.map((color) => `<button class="accent-swatch ${editor.color.toLowerCase() === color.toLowerCase() ? 'active' : ''}" type="button" style="--sw:${color}" data-act="profile-color" data-color="${color}"><span></span></button>`).join('')}
            </div>
          </div>
          <div class="profile-form-actions">
            <button class="btn ghost small-btn" type="button" data-act="close-profile-modal">Vazgeç</button>
            <button class="btn primary" type="button" data-act="save-profile">${icon('check', 15)} ${editor.id ? 'Kaydet' : 'Profil oluştur'}</button>
          </div>
        </div>
      </div>
    </div>`;
  $('#profile-backdrop')?.addEventListener('mousedown', (event) => {
    if (event.target.id === 'profile-backdrop') closeProfileModal();
  });
  $('#profile-name')?.addEventListener('input', (event) => {
    if (!state.profileEditor) return;
    state.profileEditor.name = event.target.value;
    const preview = $('#profile-preview-name');
    if (preview) preview.textContent = event.target.value || 'Profil';
  });
}

async function saveProfileEditor() {
  const editor = state.profileEditor;
  if (!editor) return;
  const nameInput = $('#profile-name');
  const name = (nameInput?.value || editor.name || '').trim();
  if (!name) {
    toast('Profil adı gerekli.', 'warning');
    nameInput?.focus();
    return;
  }
  try {
    let result;
    if (editor.id) result = await invoke(api.profiles.update, editor.id, { name, emoji: editor.emoji, color: editor.color });
    else result = await invoke(api.profiles.add, { name, emoji: editor.emoji, color: editor.color });
    if (result?.state) applyPublicState(result.state);
    state.profileEditor = null;
    const root = $('#modal-root');
    if (root && !state.compose) root.innerHTML = '';
    toast(editor.id ? 'Profil güncellendi.' : 'Profil oluşturuldu.', 'success');
    renderAll();
    if (state.settingsOpen) renderSettings();
  } catch (err) {
    toast('Profil kaydedilemedi: ' + err.message, 'error');
  }
}

async function deleteProfileById(id) {
  const profile = state.profiles.find((p) => p.id === id);
  if (!profile) return;
  const ok = await confirmDialog({
    title: 'Profil silinsin mi?',
    message: `“${profile.name}” profili silinecek. İçindeki hesaplar varsayılan profile taşınır, e-postalar korunur.`,
    confirmText: 'Profili sil',
    danger: true
  });
  if (!ok) return;
  try {
    const result = await invoke(api.profiles.remove, id);
    if (result?.state) applyPublicState(result.state);
    state.folders = [];
    state.messages = [];
    state.currentMessage = null;
    state.activeUid = null;
    selectProfile(state.activeProfileId);
    toast('Profil silindi, hesaplar taşındı.', 'success');
    renderAll();
    if (state.settingsOpen) renderSettings();
    if (state.activeAccountId) {
      await loadFolders();
      if (state.folderPath) await loadMessages();
    }
  } catch (err) {
    toast('Profil silinemedi: ' + err.message, 'error');
  }
}

/* ---------- Global events ---------- */

function syncAppearanceControls() {
  if (!state.settingsOpen || state.settingsTab !== 'appearance') return;
  renderSettings();
}

function sendAIInput() {
  const input = $('#ai-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  input.style.height = 'auto';
  sendAIChat(text);
}

function sendAICommandInput() {
  const input = $('#ai-command-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  submitAICommand(text);
}

async function handleAction(actNode, event) {
  const act = actNode.dataset.act;
  switch (act) {
    case 'toggle-sidebar': {
      state.sidebarHidden = !state.sidebarHidden;
      localStorage.setItem('xs.sidebar', state.sidebarHidden ? 'hidden' : 'visible');
      document.body.classList.toggle('sidebar-hidden', state.sidebarHidden);
      break;
    }
    case 'brand-home': {
      state.search = '';
      const search = $('#global-search');
      if (search) search.value = '';
      const inbox = findFolderByKind('inbox');
      if (inbox) selectFolder(inbox.path);
      else renderList();
      break;
    }
    case 'cycle-theme':
      cycleTheme();
      break;
    case 'clear-search': {
      state.search = '';
      const input = $('#global-search');
      if (input) {
        input.value = '';
        input.focus();
      }
      $('#search-clear')?.classList.add('hidden');
      renderList();
      break;
    }
    case 'compose':
      openCompose({ mode: 'new' });
      break;
    case 'add-account':
      openAccountEditor({ provider: 'gmail' });
      break;
    case 'add-local-account':
      openAccountEditor({ provider: 'xshezz' });
      break;
    case 'open-ai':
      openAIDrawer('chat');
      break;
    case 'open-ai-settings':
      openSettings('ai');
      break;
    case 'close-ai':
      closeAIDrawer();
      break;
    case 'open-settings':
      openSettings(actNode.dataset.tab || 'appearance');
      break;
    case 'select-account':
      await selectAccount(actNode.dataset.id);
      break;
    case 'select-folder':
      await selectFolder(decodeURIComponent(actNode.dataset.path || ''));
      break;
    case 'profile-menu':
      showProfileMenu(actNode);
      break;
    case 'folder-menu':
      openFolderMenu(actNode);
      break;
    case 'refresh':
      await refreshAllData();
      break;
    case 'set-filter':
      setFilter(actNode.dataset.filter || 'all');
      break;
    case 'toggle-select-mode': {
      state.selectionMode = !state.selectionMode;
      state.selectedUids.clear();
      renderList();
      break;
    }
    case 'select-all-visible':
      selectAllVisible();
      break;
    case 'bulk-read':
      await bulkAction('read');
      break;
    case 'bulk-unread':
      await bulkAction('unread');
      break;
    case 'bulk-archive':
      await bulkAction('archive');
      break;
    case 'bulk-spam':
      await bulkAction('spam');
      break;
    case 'bulk-trash':
      await bulkAction('trash');
      break;
    case 'win-minimize':
      await invoke(api.window.minimize);
      break;
    case 'win-maximize':
      await invoke(api.window.toggleMaximize);
      break;
    case 'win-close':
      await invoke(api.window.close);
      break;
    case 'update-download':
      await downloadUpdate();
      break;
    case 'update-cancel': {
      state.update = await invoke(api.updates.cancel).catch(() => state.update);
      renderUpdateBanner();
      if (state.settingsOpen && state.settingsTab === 'updates') {
        const node = $('#update-settings-status');
        if (node) node.innerHTML = renderUpdateSettingsStatus();
      }
      break;
    }
    case 'update-install':
      await invoke(api.updates.install).catch((err) => toast(err.message, 'error'));
      break;
    case 'update-dismiss':
      state.updateNotesOpen = false;
      state.updateDismissedVersion = state.update?.latestVersion || '';
      renderUpdateBanner();
      break;
    case 'update-notes':
      state.updateNotesOpen = !state.updateNotesOpen;
      renderUpdateBanner();
      break;
    case 'check-updates':
      await checkForUpdates(true);
      break;
    case 'open-release':
      await invoke(api.updates.openRelease).catch(() => {});
      break;
    case 'ai-tab':
      setAITab(actNode.dataset.tab || 'chat');
      break;
    case 'ai-send':
      sendAIInput();
      break;
    case 'ai-command-send':
      sendAICommandInput();
      break;
    case 'ai-quick':
      runQuickAI(actNode.dataset.quick || 'summarize');
      break;
    case 'command-example': {
      const text = actNode.dataset.text || '';
      setAITab('command');
      submitAICommand(text);
      break;
    }
    case 'apply-plan':
      await applyAIPlan(Number(actNode.dataset.plan));
      break;
    case 'discard-plan': {
      const index = Number(actNode.dataset.plan);
      if (Number.isInteger(index)) state.ai.plans.splice(index, 1);
      renderAICommands();
      break;
    }
    case 'use-ai-draft': {
      if (!state.ai.lastDraft) {
        toast('Kullanılabilir bir AI taslağı yok.', 'warning');
        break;
      }
      closeAIDrawer();
      openCompose({ mode: state.currentMessage ? 'reply' : 'new', message: state.currentMessage, aiDraft: state.ai.lastDraft });
      break;
    }
    case 'ai-summarize':
      openAIDrawer('chat');
      runQuickAI('summarize');
      break;
    case 'reply':
      if (state.currentMessage) openCompose({ mode: 'reply', message: state.currentMessage });
      break;
    case 'forward':
      if (state.currentMessage) openCompose({ mode: 'forward', message: state.currentMessage });
      break;
    case 'toggle-star':
      await toggleStar();
      break;
    case 'message-menu':
      openMessageMenu(actNode);
      break;
    case 'mark-read':
    case 'mark-unread':
      await toggleReadState();
      break;
    case 'archive':
      await messageAction('archive');
      break;
    case 'spam':
      await messageAction('spam');
      break;
    case 'trash':
      await messageAction('trash');
      break;
    case 'move-inbox':
      await messageAction('move-inbox');
      break;
    case 'show-images':
      await showImages();
      break;
    case 'save-attachment':
      await saveAttachment(Number(actNode.dataset.index), actNode.dataset.name);
      break;
    case 'close-message':
      state.currentMessage = null;
      state.activeUid = null;
      state.messageError = '';
      renderReader();
      renderList();
      break;
    case 'retry-message':
      if (state.activeUid) await openMessage(state.activeUid, { force: true });
      break;
    case 'close-compose':
      if (event && event.target.closest('.compose-backdrop') && event.target.id !== 'compose-backdrop') break;
      closeCompose();
      break;
    case 'compose-send':
      await sendCompose();
      break;
    case 'compose-draft':
      await saveComposeDraft();
      break;
    case 'compose-attach':
      await addComposeAttachments();
      break;
    case 'toggle-cc':
      toggleCcFields();
      break;
    case 'remove-attachment': {
      const index = Number(actNode.dataset.index);
      if (state.compose && Number.isInteger(index)) {
        state.compose.attachments.splice(index, 1);
        renderComposeAttachments();
        state.compose.dirty = true;
      }
      break;
    }
    case 'editor-format':
      editorFormat(actNode.dataset.format || 'bold');
      break;
    case 'close-settings':
      if (event && event.type === 'click' && actNode.classList.contains('settings-backdrop')) {
        closeSettings();
        break;
      }
      closeSettings();
      break;
    case 'settings-tab':
      state.settingsTab = actNode.dataset.tab || 'appearance';
      renderSettings();
      break;
    case 'set-theme-mode':
      setThemeMode(actNode.dataset.mode || 'dark');
      break;
    case 'set-accent': {
      const color = actNode.dataset.color || '#8b9dff';
      state.settings.theme.accent = color;
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { accent: color } });
      $$('.accent-swatch').forEach((node) => node.classList.toggle('active', node.dataset.color === color));
      break;
    }
    case 'set-density': {
      const density = actNode.dataset.density === 'compact' ? 'compact' : 'comfortable';
      state.settings.theme.density = density;
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { density } });
      renderSettings();
      break;
    }
    case 'set-wallpaper': {
      const wallpaper = actNode.dataset.wallpaper || 'aurora';
      state.settings.theme.wallpaper = wallpaper;
      applyAppearance({ rerenderBrand: false });
      scheduleAppearanceSave({ theme: { wallpaper } });
      renderSettings();
      break;
    }
    case 'pick-wallpaper':
      await pickWallpaper();
      break;
    case 'pick-logo':
      await pickLogo();
      break;
    case 'reset-logo':
      await resetLogo();
      break;
    case 'save-app-name':
      await saveAppName();
      break;
    case 'new-profile':
      openProfileModal(null);
      break;
    case 'edit-profile':
      openProfileModal(actNode.dataset.id || null);
      break;
    case 'switch-profile':
      await switchProfile(actNode.dataset.id);
      if (state.settingsOpen) renderSettings();
      break;
    case 'delete-profile':
      await deleteProfileById(actNode.dataset.id);
      break;
    case 'edit-account':
      openAccountEditor({ id: actNode.dataset.id });
      break;
    case 'delete-account':
      await deleteAccountById(actNode.dataset.id);
      break;
    case 'test-account':
      await testAccountById(actNode.dataset.id);
      break;
    case 'set-ai-provider':
      setAIProvider(actNode.dataset.provider || 'free');
      break;
    case 'save-ai':
      await saveAIProviderFields();
      renderSettings();
      break;
    case 'save-ai-key':
      await saveAIKey(actNode.dataset.key || 'openai');
      break;
    case 'clear-ai-key':
      await clearAIKey(actNode.dataset.key || 'openai');
      break;
    case 'test-ai':
      await testAI();
      break;
    case 'save-update-config':
      await saveUpdateConfig();
      break;
    case 'save-web':
      await saveWebConfig();
      break;
    case 'copy-web-token':
      await copyText(state.settings.web?.token || '');
      break;
    case 'regenerate-web-token':
      await regenerateWebToken();
      break;
    case 'open-web-panel':
      try {
        await invoke(api.web.open);
      } catch (err) {
        toast('Panel açılamadı: ' + err.message, 'error');
      }
      break;
    case 'open-data-folder':
      await invoke(api.openDataFolder).catch((err) => toast(err.message, 'error'));
      break;
    case 'export-data': {
      try {
        const result = await invoke(api.exportData);
        if (result?.path) toast('Yedek kaydedildi: ' + result.path, 'success', 5000);
      } catch (err) {
        toast('Dışa aktarma başarısız: ' + err.message, 'error');
      }
      break;
    }
    case 'open-external':
      if (actNode.dataset.url) await invoke(api.openExternal, actNode.dataset.url).catch((err) => toast(err.message, 'error'));
      break;
    case 'close-account-editor':
      closeAccountEditor();
      break;
    case 'account-provider':
      readAccountEditorInputs();
      applyProviderPreset(actNode.dataset.provider || 'custom');
      break;
    case 'test-account-editor':
      await testAccountEditor();
      break;
    case 'save-account-editor':
      await saveAccountEditor();
      break;
    case 'close-profile-modal':
      closeProfileModal();
      break;
    case 'save-profile':
      await saveProfileEditor();
      break;
    case 'profile-emoji': {
      if (!state.profileEditor) break;
      state.profileEditor.emoji = actNode.dataset.emoji || '✨';
      const avatar = $('#profile-preview-avatar');
      if (avatar) avatar.textContent = state.profileEditor.emoji;
      $$('.emoji-btn').forEach((node) => node.classList.toggle('active', node.dataset.emoji === state.profileEditor.emoji));
      break;
    }
    case 'profile-color': {
      if (!state.profileEditor) break;
      state.profileEditor.color = actNode.dataset.color || '#8b9dff';
      const avatar = $('#profile-preview-avatar');
      if (avatar) avatar.style.setProperty('--pcolor', state.profileEditor.color);
      $$('.small-swatches .accent-swatch').forEach((node) => node.classList.toggle('active', node.dataset.color === state.profileEditor.color));
      break;
    }
    default:
      break;
  }
}

function wireGlobalEvents() {
  document.addEventListener('click', (event) => {
    const rowActNode = event.target.closest('[data-row-act]');
    if (rowActNode) {
      event.stopPropagation();
      const row = rowActNode.closest('.mail-row');
      const uid = rowActNode.dataset.uid || row?.dataset.uid;
      if (rowActNode.dataset.rowAct === 'select') {
        toggleSelect(uid);
        return;
      }
      if (rowActNode.dataset.rowAct === 'star') {
        const message = state.messages.find((m) => String(m.uid) === String(uid));
        if (!message) return;
        const next = !message.flagged;
        message.flagged = next;
        if (state.currentMessage && String(state.currentMessage.uid) === String(uid)) state.currentMessage.flagged = next;
        renderList();
        if (state.currentMessage) renderReader();
        const account = activeAccount();
        const folder = currentFolder();
        if (account && folder) {
          invoke(api.mail.action, {
            accountId: account.id,
            folder: folder.path,
            action: next ? 'flag' : 'unflag',
            uids: [uid]
          }).catch((err) => toast('Yıldız güncellenemedi: ' + err.message, 'error'));
        }
        return;
      }
      return;
    }
    const actNode = event.target.closest('[data-act]');
    if (!actNode) {
      const row = event.target.closest('.mail-row');
      if (row && row.dataset.uid) openMessage(row.dataset.uid);
      return;
    }
    if (actNode.closest('.popover-layer')) return;
    event.preventDefault();
    handleAction(actNode, event);
  });

  document.addEventListener('change', (event) => {
    const toggle = event.target.closest('[data-act-toggle]');
    if (toggle) {
      const act = toggle.dataset.actToggle;
      if (act === 'toggle-ai-context') toggleAIContext(toggle.checked);
      if (act === 'toggle-remote-images') {
        state.settings.privacy.loadRemoteImages = toggle.checked;
        saveSettings({ privacy: { loadRemoteImages: toggle.checked } }).catch(() => {});
      }
      if (act === 'toggle-update-enabled' || act === 'toggle-update-auto') {
        state.settings.update[act === 'toggle-update-enabled' ? 'enabled' : 'autoCheck'] = toggle.checked;
      }
      if (act === 'toggle-web-enabled' || act === 'toggle-web-lan') {
        state.settings.web[act === 'toggle-web-enabled' ? 'enabled' : 'bindLan'] = toggle.checked;
      }
      return;
    }
    if (event.target.matches('[data-ai-context]')) {
      toggleAIContext(event.target.checked);
    }
  });

  const search = $('#global-search');
  if (search) {
    search.addEventListener('input', () => {
      state.search = search.value;
      $('#search-clear')?.classList.toggle('hidden', !state.search);
      renderList();
    });
    search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        search.value = '';
        state.search = '';
        search.blur();
        $('#search-clear')?.classList.add('hidden');
        renderList();
      }
    });
  }

  const aiInput = $('#ai-input');
  if (aiInput) {
    aiInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendAIInput();
      }
    });
    aiInput.addEventListener('input', () => {
      aiInput.style.height = 'auto';
      aiInput.style.height = Math.min(aiInput.scrollHeight, 130) + 'px';
    });
  }

  const commandInput = $('#ai-command-input');
  if (commandInput) {
    commandInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        sendAICommandInput();
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    const meta = event.ctrlKey || event.metaKey;
    const target = event.target;
    const typing = target && (target.matches('input, textarea, select') || target.isContentEditable);
    if (meta && !event.shiftKey && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      openCompose({ mode: 'new' });
      return;
    }
    if (meta && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#global-search')?.focus();
      $('#global-search')?.select();
      return;
    }
    if (meta && event.key === ',') {
      event.preventDefault();
      openSettings('appearance');
      return;
    }
    if (meta && event.key.toLowerCase() === 'r' && !typing) {
      event.preventDefault();
      refreshAllData();
      return;
    }
    if (event.key === 'Escape') {
      if (document.querySelector('.popover-layer')) {
        document.querySelectorAll('.popover-layer').forEach((node) => node.remove());
        return;
      }
      if (state.compose) {
        closeCompose();
        return;
      }
      if (state.accountEditor) {
        closeAccountEditor();
        return;
      }
      if (state.profileEditor) {
        closeProfileModal();
        return;
      }
      if (state.settingsOpen) {
        closeSettings();
        return;
      }
      if (state.ai.open) {
        closeAIDrawer();
        return;
      }
      if (state.selectionMode) {
        state.selectionMode = false;
        state.selectedUids.clear();
        renderList();
        return;
      }
    }
    if (!typing && (event.key === 'u' || event.key === 'U')) {
      const message = state.currentMessage;
      if (message) {
        event.preventDefault();
        toggleReadState();
      }
    }
    if (!typing && event.key === 'Delete' && state.selectionMode && state.selectedUids.size) {
      event.preventDefault();
      bulkAction('trash');
    }
  });

  window.addEventListener('resize', () => {
    renderWindowControls();
  });
}

/* ---------- Boot ---------- */

async function boot() {
  setupStaticIcons();
  wireGlobalEvents();
  try {
    const bootInfo = await invoke(api.bootstrap);
    hydrateBoot(bootInfo);
    if (state.isDemo) {
      state.update = {
        status: 'available',
        currentVersion: state.boot?.version || '1.0.0',
        latestVersion: '1.1.0',
        releaseName: 'Camsı iyileştirmeler ve hızlandırılmış senkronizasyon',
        notes: '• Daha akıcı cam efektleri\n• Web panelinde toplu işlemler\n• Gmail ve Outlook için daha hızlı klasör eşitleme',
        progress: 0,
        downloaded: 0,
        total: 0
      };
    }
    state.maxWindow = await invoke(api.window.isMaximized).then((r) => Boolean(r?.maximized)).catch(() => false);
    applyAppearance();
    renderAll();
    renderAIStatus();
    renderUpdateBanner();

    if (state.activeAccountId) {
      await loadFolders();
      if (state.folderPath) await loadMessages();
    }
    if (state.isDemo && state.messages.length) {
      await openMessage(state.messages[0].uid, { force: true });
    }
    state.booted = true;
    finishSplash();
    await invoke(api.ready).catch(() => {});
  } catch (err) {
    showBootError(err);
  }
}

function finishSplash() {
  const splash = $('#splash');
  if (!splash) return;
  splash.classList.add('splash-out');
  setTimeout(() => {
    splash.classList.add('hidden');
    splash.setAttribute('aria-hidden', 'true');
  }, 520);
}

function showBootError(err) {
  const splash = $('#splash');
  if (!splash) return;
  const status = $('#splash-status');
  if (status) status.textContent = 'Uygulama başlatılamadı.';
  const errorBox = $('#splash-error');
  if (errorBox) {
    errorBox.classList.remove('hidden');
    errorBox.textContent = cleanError(err);
  }
  console.error('Boot error:', err);
}

if (typeof api === 'undefined' || !api) {
  showBootError(new Error('Electron köprüsü bulunamadı. Uygulamayı Electron üzerinden başlatın.'));
} else {
  boot();
}

window.addEventListener('error', (event) => {
  console.error('Renderer error:', event.error || event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  console.error('Renderer promise rejection:', event.reason);
});

