'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { once } = require('node:events');
const { app, shell } = require('electron');

function parseVersion(value) {
  const match = String(value || '')
    .trim()
    .replace(/^v/i, '')
    .match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] || ''
  };
}

function isNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  if (a.major !== b.major) return a.major > b.major;
  if (a.minor !== b.minor) return a.minor > b.minor;
  if (a.patch !== b.patch) return a.patch > b.patch;
  if (a.pre && !b.pre) return false;
  if (!a.pre && b.pre) return true;
  return a.pre > b.pre;
}

function assetScore(asset, platform, arch) {
  const name = String(asset.name || '').toLowerCase();
  if (!name || name.endsWith('.blockmap') || name.endsWith('.yml') || name.endsWith('.yaml') || name.includes('checksum')) {
    return -1;
  }
  if (platform === 'win32') {
    if (name.endsWith('.exe') && name.includes('setup')) return 100;
    if (name.endsWith('.exe')) return 80;
    if (name.endsWith('.msi')) return 60;
    return -1;
  }
  if (platform === 'darwin') {
    if (name.endsWith('.dmg')) {
      if (name.includes(arch)) return 100;
      if (name.includes('universal')) return 90;
      return 70;
    }
    if (name.endsWith('.zip')) return 50;
    return -1;
  }
  if (name.endsWith('.appimage')) return 100;
  if (name.endsWith('.deb')) return 70;
  if (name.endsWith('.rpm')) return 60;
  return -1;
}

function pickAsset(assets, platform, arch) {
  const scored = (assets || [])
    .map((asset) => ({ asset, score: assetScore(asset, platform, arch) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score);
  return scored[0]?.asset || null;
}

class UpdateService {
  constructor(store, emit) {
    this.store = store;
    this.emit = emit || (() => {});
    this.state = {
      status: 'idle',
      currentVersion: app.getVersion(),
      latestVersion: '',
      releaseName: '',
      notes: '',
      publishedAt: '',
      htmlUrl: '',
      asset: null,
      progress: 0,
      downloaded: 0,
      total: 0,
      filePath: '',
      message: '',
      error: '',
      manual: false
    };
    this.downloadAbort = null;
    this.checking = false;
  }

  getState() {
    return this.state;
  }

  setState(patch) {
    this.state = { ...this.state, ...patch };
    this.emit(this.state);
    return this.state;
  }

  updateConfig() {
    const update = this.store.getSettings().update;
    return {
      enabled: update.enabled !== false,
      owner: String(update.owner || 'xshezz').trim(),
      repo: String(update.repo || 'xshezz-mail').trim(),
      manifestUrl: String(update.manifestUrl || '').trim()
    };
  }

  async fetchJson(url, timeoutMs = 25000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/vnd.github+json, application/json',
          'User-Agent': 'XShezz-Mail/' + app.getVersion()
        },
        signal: controller.signal
      });
      if (!response.ok) {
        if (response.status === 404) throw new Error('Sürüm bilgisi bulunamadı (404). Depo veya sürüm henüz yayınlanmamış olabilir.');
        if (response.status === 403) throw new Error('GitHub istek sınırına ulaşıldı. Daha sonra tekrar deneyin.');
        throw new Error(`Güncelleme sunucusu ${response.status} hatası döndürdü.`);
      }
      return await response.json();
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('Güncelleme kontrolü zaman aşımına uğradı.');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  normalizeRelease(data, config) {
    if (config.manifestUrl) {
      const assets = [];
      if (Array.isArray(data.assets)) {
        for (const asset of data.assets) {
          if (typeof asset === 'string') assets.push({ name: path.basename(asset.split('?')[0]), url: asset });
          else if (asset && asset.url) assets.push({ name: asset.name || path.basename(String(asset.url).split('?')[0]), size: asset.size || 0, url: asset.url });
        }
      } else if (data.assets && typeof data.assets === 'object') {
        for (const [key, value] of Object.entries(data.assets)) {
          if (!value) continue;
          const url = typeof value === 'string' ? value : value.url;
          const name = typeof value === 'string' ? path.basename(value.split('?')[0]) : value.name || path.basename(String(url).split('?')[0]);
          if (url) assets.push({ name, size: typeof value === 'object' ? value.size || 0 : 0, url });
        }
      } else if (data.url) {
        assets.push({ name: data.assetName || path.basename(String(data.url).split('?')[0]), size: data.size || 0, url: data.url });
      }
      return {
        version: String(data.version || data.tag_name || '').replace(/^v/i, ''),
        name: data.name || data.releaseName || 'XShezz Mail güncellemesi',
        notes: data.notes || data.body || '',
        publishedAt: data.publishedAt || data.published_at || '',
        htmlUrl: data.htmlUrl || data.html_url || config.manifestUrl,
        assets
      };
    }
    return {
      version: String(data.tag_name || data.name || '').replace(/^v/i, ''),
      name: data.name || data.tag_name || 'XShezz Mail güncellemesi',
      notes: data.body || '',
      publishedAt: data.published_at || '',
      htmlUrl: data.html_url || `https://github.com/${this.owner}/${this.repo}/releases`,
      assets: (data.assets || []).map((asset) => ({
        name: asset.name,
        size: Number(asset.size) || 0,
        url: asset.browser_download_url,
        contentType: asset.content_type
      }))
    };
  }

  async check({ manual = false } = {}) {
    if (this.checking) return this.state;
    const config = this.updateConfig();
    if (!config.enabled && !manual) {
      return this.setState({ status: 'disabled', manual, message: 'Güncelleme kontrolü kapalı.' });
    }
    this.checking = true;
    this.setState({ status: 'checking', manual, error: '', message: 'Güncellemeler kontrol ediliyor…' });
    try {
      const url = config.manifestUrl
        ? config.manifestUrl
        : `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/releases/latest`;
      this.owner = config.owner;
      this.repo = config.repo;
      const data = await this.fetchJson(url);
      const release = this.normalizeRelease(data, config);
      if (!release.version) throw new Error('Sürüm bilgisi okunamadı.');
      const asset = pickAsset(release.assets, process.platform, process.arch);
      if (release.version && isNewer(release.version, app.getVersion())) {
        return this.setState({
          status: 'available',
          latestVersion: release.version,
          releaseName: release.name,
          notes: release.notes || '',
          publishedAt: release.publishedAt,
          htmlUrl: release.htmlUrl,
          asset,
          progress: 0,
          downloaded: 0,
          total: asset?.size || 0,
          filePath: '',
          message: `Yeni güncelleme bulundu: v${release.version}`,
          error: ''
        });
      }
      return this.setState({
        status: 'up-to-date',
        latestVersion: release.version,
        releaseName: release.name,
        notes: '',
        message: `En son sürümü kullanıyorsunuz (v${app.getVersion()}).`,
        error: ''
      });
    } catch (err) {
      return this.setState({
        status: 'error',
        error: err.message,
        message: manual ? 'Güncelleme kontrol edilemedi: ' + err.message : 'Güncelleme kontrolü başarısız.'
      });
    } finally {
      this.checking = false;
    }
  }

  safeDownloadUrl(rawUrl) {
    let url;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new Error('Geçersiz güncelleme indirme adresi.');
    }
    const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
      throw new Error('Güvenlik nedeniyle güncellemeler yalnızca HTTPS üzerinden indirilir.');
    }
    return url;
  }

  async download() {
    if (this.state.status === 'downloading') return this.state;
    if (!this.state.asset || !this.state.asset.url) {
      if (this.state.htmlUrl) {
        await shell.openExternal(this.state.htmlUrl);
        return this.state;
      }
      throw new Error('Bu sürüm için uygun kurulum dosyası bulunamadı.');
    }
    const asset = this.state.asset;
    const url = this.safeDownloadUrl(asset.url);
    const fileName = path.basename(decodeURIComponent(url.pathname)) || `XShezz-Mail-${this.state.latestVersion}-update`;
    const dir = path.join(app.getPath('downloads'), 'XShezz Mail Güncellemeleri');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, fileName.replace(/[<>:"/\\|?*]/g, '_'));
    const partialPath = filePath + '.part';
    const controller = new AbortController();
    this.downloadAbort = controller;
    this.setState({
      status: 'downloading',
      progress: 0,
      downloaded: 0,
      total: asset.size || 0,
      filePath,
      error: '',
      message: 'Güncelleme indiriliyor…'
    });
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'XShezz-Mail/' + app.getVersion(), Accept: 'application/octet-stream' },
        signal: controller.signal,
        redirect: 'follow'
      });
      if (!response.ok) throw new Error(`İndirme sunucusu ${response.status} hatası döndürdü.`);
      if (!response.body) throw new Error('İndirme akışı başlatılamadı.');
      const total = Number(response.headers.get('content-length')) || asset.size || 0;
      this.setState({ total });
      const out = fs.createWriteStream(partialPath);
      let downloaded = 0;
      let lastEmit = 0;
      const stream = Readable.fromWeb(response.body);
      try {
        for await (const chunk of stream) {
          downloaded += chunk.length;
          if (!out.write(chunk)) await once(out, 'drain');
          const now = Date.now();
          if (now - lastEmit > 180) {
            lastEmit = now;
            this.setState({
              downloaded,
              total,
              progress: total ? Math.min(99, Math.round((downloaded / total) * 100)) : 0
            });
          }
        }
      } finally {
        await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
      }
      fs.renameSync(partialPath, filePath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 1024) {
        throw new Error('İndirilen dosya geçersiz görünüyor.');
      }
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(filePath, 0o755);
        } catch {
          /* yoksay */
        }
      }
      return this.setState({
        status: 'ready',
        progress: 100,
        downloaded,
        total: total || downloaded,
        filePath,
        message: 'Güncelleme indirildi. Kurulum başlatılıyor…',
        error: ''
      });
    } catch (err) {
      try {
        if (fs.existsSync(partialPath)) fs.unlinkSync(partialPath);
      } catch {
        /* yoksay */
      }
      return this.setState({
        status: 'error',
        message: 'Güncelleme indirilemedi: ' + (err.name === 'AbortError' ? 'indirme iptal edildi' : err.message),
        error: err.message
      });
    } finally {
      this.downloadAbort = null;
    }
  }

  cancelDownload() {
    if (this.downloadAbort) {
      try {
        this.downloadAbort.abort();
      } catch {
        /* yoksay */
      }
    }
    return this.setState({ status: 'available', message: 'İndirme iptal edildi.' });
  }

  async install() {
    if (!this.state.filePath || !fs.existsSync(this.state.filePath)) {
      return this.setState({ status: 'error', message: 'İndirilen kurulum dosyası bulunamadı.' });
    }
    this.setState({ message: 'Kurulum açılıyor. Hesaplarınız korunacak.' });
    const filePath = this.state.filePath;
    if (process.platform === 'linux') {
      shell.showItemInFolder(filePath);
      return this.setState({
        status: 'ready',
        message:
          'Linux: İndirilen AppImage/paket dosyasını mevcut uygulamanın yerine koyun. Profilleriniz ve hesaplarınız korunur. .deb kullanıyorsanız paket yöneticinizle kurabilirsiniz.'
      });
    }
    const openError = await shell.openPath(filePath);
    if (openError) {
      shell.showItemInFolder(filePath);
      return this.setState({ status: 'error', message: 'Kurulum açılamadı: ' + openError });
    }
    setTimeout(() => {
      app.quit();
    }, 1400);
    return this.state;
  }

  openReleasePage() {
    if (this.state.htmlUrl) shell.openExternal(this.state.htmlUrl);
  }
}

module.exports = { UpdateService, isNewer, parseVersion };
