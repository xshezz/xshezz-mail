/* ============================================================
   XShezz Mail — tanıtım sitesi etkileşimleri
   ============================================================ */
'use strict';

const REPO = 'xshezz/xshezz-mail';
const RELEASES_URL = `https://github.com/${REPO}/releases`;
const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

/* ---------- Tema ---------- */

const themeToggle = $('#theme-toggle');
const THEME_KEY = 'xshezz.site.theme';

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#e9edf7' : '#070a13');
  if (themeToggle) {
    themeToggle.innerHTML =
      theme === 'light'
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M21.5 12h-2M4.5 12h-2M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4M18.7 18.7l-1.4-1.4M6.7 6.7 5.3 5.3"/></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20.5 14.2A8.6 8.6 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7Z"/></svg>';
  }
}

let storedTheme = 'dark';
try {
  storedTheme = localStorage.getItem(THEME_KEY) || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
} catch {
  /* localStorage kullanılamıyorsa varsayılan */
}
applyTheme(storedTheme);

themeToggle?.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  applyTheme(next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    /* yoksay */
  }
});

/* ---------- Kahraman ekran görüntüsü ---------- */

const heroShot = $('#hero-shot');
if (heroShot) {
  const frame = heroShot.closest('.shot-frame');
  const settle = () => {
    if (heroShot.naturalWidth > 40) frame?.classList.add('has-shot');
  };
  if (heroShot.complete) settle();
  else {
    heroShot.addEventListener('load', settle);
    heroShot.addEventListener('error', () => frame?.classList.remove('has-shot'));
  }
}

/* ---------- Yardımcılar ---------- */

function toast(message) {
  const node = $('#site-toast');
  if (!node) return;
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => node.classList.remove('show'), 2600);
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return '';
  }
}

function detectOS() {
  const ua = navigator.userAgent || '';
  if (/Windows/i.test(ua)) return 'win';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  if (/Android/i.test(ua)) return 'android';
  if (/Linux/i.test(ua)) return 'linux';
  return 'unknown';
}

const OS_LABELS = { win: 'Windows', linux: 'Linux', mac: 'macOS' };

/* ---------- Sürüm verisi ---------- */

function pickAssets(assets) {
  const list = Array.isArray(assets) ? assets : [];
  const byExt = (extensions) =>
    list.filter((asset) => extensions.some((ext) => String(asset.name || '').toLowerCase().endsWith(ext)));
  const win = byExt(['.exe']).sort((a, b) => (/setup/i.test(b.name) ? 1 : 0) - (/setup/i.test(a.name) ? 1 : 0))[0];
  const linuxApp = byExt(['.appimage'])[0];
  const linuxDeb = byExt(['.deb'])[0];
  const mac = byExt(['.dmg'])[0] || byExt(['.zip']).find((asset) => /mac|darwin|arm64|x64/i.test(asset.name));
  return {
    win,
    linux: linuxApp || linuxDeb,
    mac
  };
}

function applyRelease(release) {
  const version = String(release.tag_name || release.name || '').replace(/^v/i, '') || '1.0.0';
  const versionLabel = 'v' + version;
  const assets = pickAssets(release.assets);

  const heroVersion = $('#hero-version');
  if (heroVersion) heroVersion.textContent = versionLabel;

  const latestVersion = $('#latest-version');
  if (latestVersion) latestVersion.textContent = versionLabel;

  const latestMeta = $('#latest-meta');
  if (latestMeta) {
    const date = release.published_at ? ' · ' + formatDate(release.published_at) : '';
    latestMeta.textContent = `${release.name || 'XShezz Mail ' + versionLabel}${date}`;
  }

  const latestLink = $('#latest-link');
  if (latestLink && release.html_url) latestLink.href = release.html_url;

  const live = $('#update-live');
  if (live) {
    live.textContent = 'güncel';
    live.classList.add('ok');
  }

  const uwTitle = $('#uw-title');
  if (uwTitle) uwTitle.textContent = 'Yeni güncelleme var!';
  const uwSub = $('#uw-sub');
  if (uwSub) {
    uwSub.textContent = `${versionLabel} yayınlandı · ${release.name || 'XShezz Mail'}`;
  }
  const uwButton = $('#uw-button');
  if (uwButton) {
    const preferred = OS_LABELS[detected] ? detected : 'win';
    const target =
      (assets[preferred] && assets[preferred].browser_download_url) ||
      (assets.win && assets.win.browser_download_url) ||
      release.html_url ||
      RELEASES_URL;
    uwButton.href = target;
    uwButton.textContent = 'Hemen İndir';
  }
  const notes = $('#uw-notes p');
  if (notes) {
    const body = String(release.body || '').trim();
    if (body) {
      notes.innerHTML = body
        .split(/\r?\n/)
        .slice(0, 7)
        .map((line) => escapeHtml(line.replace(/^[-*]\s*/, '• ')))
        .join('<br />');
    }
  }

  const labels = {
    win: assets.win ? `Kurulum · ${assets.win.name}` : 'Kurulum · x64',
    linux: assets.linux ? `${assets.linux.name.endsWith('.deb') ? 'DEB' : 'AppImage'} · x64` : 'AppImage · x64',
    mac: assets.mac ? `${assets.mac.name.endsWith('.dmg') ? 'DMG' : 'ZIP'} · ${/arm64/i.test(assets.mac.name) ? 'Apple Silicon' : 'Evrensel'}` : 'DMG · Apple Silicon'
  };
  for (const key of ['win', 'linux', 'mac']) {
    const label = document.getElementById('dl-' + key);
    if (label) label.textContent = labels[key];
    const anchor = document.querySelector(`[data-os="${key}"]`);
    if (anchor) {
      anchor.href =
        (assets[key] && assets[key].browser_download_url) ||
        release.html_url ||
        RELEASES_URL;
    }
  }

  return { version, assets };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadLatestRelease() {
  const live = $('#update-live');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const response = await fetch(LATEST_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const release = await response.json();
    if (!release || !release.tag_name) throw new Error('Sürüm bilgisi boş');
    applyRelease(release);
  } catch {
    if (live) live.textContent = 'GitHub';
    const sub = $('#uw-sub');
    if (sub) sub.textContent = 'Sürüm bilgisi GitHub’dan alınacak';
  }
}

loadLatestRelease();

/* ---------- İşletim sistemini öne çıkar ---------- */

const detected = detectOS();
if (OS_LABELS[detected]) {
  const primary = document.querySelector('#download-buttons [data-os="win"]');
  const detectedButton = document.querySelector(`#download-buttons [data-os="${detected}"]`);
  if (primary && detectedButton && detected !== 'win') {
    primary.classList.remove('primary');
    primary.classList.add('glassy');
    detectedButton.classList.remove('glassy');
    detectedButton.classList.add('primary');
  }
  const hero = $('#hero-download');
  if (hero) {
    const label = hero.querySelector('span:not(.version-chip)');
    // Düğme metni sade kalsın; sürüm rozeti hemen yanında.
    if (label && detected !== 'win') hero.setAttribute('aria-label', `${OS_LABELS[detected]} sürümünü indir`);
  }
}

/* ---------- Klonla ---------- */

$('#copy-clone')?.addEventListener('click', async (event) => {
  const command = 'git clone https://github.com/xshezz/xshezz-mail';
  try {
    await navigator.clipboard.writeText(command);
    toast('Klonlama komutu kopyalandı.');
  } catch {
    const button = event.currentTarget;
    const range = document.createRange();
    range.selectNodeContents(button);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    toast('Metni seçip kopyalayabilirsiniz.');
  }
});

/* ---------- Yumuşak kaydırma (eski tarayıcılar) ---------- */

$$('a[href^="#"]').forEach((anchor) => {
  anchor.addEventListener('click', (event) => {
    const id = anchor.getAttribute('href').slice(1);
    if (!id) return;
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', '#' + id);
  });
});

/* ---------- Dış bağlantı güvenliği ---------- */

$$('a[target="_blank"]').forEach((anchor) => {
  if (!anchor.rel) anchor.rel = 'noreferrer';
});

/* ---------- Başlangıç ---------- */

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !loadLatestRelease._done) {
    loadLatestRelease._done = true;
  }
});
