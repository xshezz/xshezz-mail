'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, safeStorage } = require('electron');

const DEFAULT_WEB_TOKEN = () => crypto.randomBytes(18).toString('hex');
const DEFAULT_RELAY_PASSWORD = () => crypto.randomBytes(9).toString('base64url');

const PROVIDER_COLORS = {
  xshezz: '#8b9dff',
  gmail: '#ea4335',
  outlook: '#0f9bf7',
  yandex: '#fc3f1d',
  icloud: '#4ea0f7',
  yahoo: '#7b0099',
  proton: '#6d4aff',
  custom: '#69e2d0'
};

function deepMerge(base, patch) {
  if (Array.isArray(base) || Array.isArray(patch)) return patch === undefined ? base : patch;
  if (typeof base !== 'object' || base === null) return patch === undefined ? base : patch;
  if (typeof patch !== 'object' || patch === null) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = deepMerge(base[key], value);
  }
  return out;
}

function defaults() {
  const now = new Date().toISOString();
  const profileId = 'prf_' + crypto.randomBytes(8).toString('hex');
  return {
    schema: 1,
    createdAt: now,
    settings: {
      language: 'tr',
      appName: 'XShezz Mail',
      logoDataUrl: '',
      notifications: true,
      minimizeToTray: false,
      theme: {
        mode: 'dark',
        accent: '#8b9dff',
        accent2: '#69e2d0',
        glass: 62,
        radius: 20,
        wallpaper: 'aurora',
        density: 'comfortable',
        fontScale: 1
      },
      update: {
        enabled: true,
        owner: 'xshezz',
        repo: 'xshezz-mail',
        manifestUrl: '',
        autoCheck: true
      },
      ai: {
        provider: 'free',
        freeEndpoint: 'https://text.pollinations.ai/openai',
        freeModel: 'openai',
        openaiModel: 'gpt-4o-mini',
        openaiBaseUrl: 'https://api.openai.com/v1',
        geminiModel: 'gemini-2.0-flash',
        ollamaUrl: 'http://127.0.0.1:11434',
        ollamaModel: 'llama3.1',
        shareEmailContext: true
      },
      privacy: {
        loadRemoteImages: false
      },
      web: {
        enabled: false,
        port: 4377,
        bindLan: false,
        token: DEFAULT_WEB_TOKEN()
      },
      localSmtp: {
        enabled: false,
        port: 2525,
        username: 'xshezz',
        accountId: ''
      }
    },
    profiles: [
      {
        id: profileId,
        name: 'Kişisel',
        emoji: '🌌',
        color: '#8b9dff'
      }
    ],
    activeProfileId: profileId,
    accounts: []
  };
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
}

class Store {
  constructor(baseDir) {
    this.baseDir = baseDir || app.getPath('userData');
    this.dbPath = path.join(this.baseDir, 'xshezz-mail.json');
    this.credentialsPath = path.join(this.baseDir, 'credentials.json');
    this.data = null;
    this.credentials = {};
    this.secureStorage = true;
    this.load();
  }

  load() {
    fs.mkdirSync(this.baseDir, { recursive: true });
    let raw = null;
    try {
      raw = JSON.parse(fs.readFileSync(this.dbPath, 'utf8'));
    } catch {
      raw = null;
    }
    this.data = deepMerge(defaults(), raw || {});
    if (!Array.isArray(this.data.profiles) || this.data.profiles.length === 0) {
      this.data = deepMerge(defaults(), this.data);
    }
    if (!this.data.activeProfileId || !this.data.profiles.some((p) => p.id === this.data.activeProfileId)) {
      this.data.activeProfileId = this.data.profiles[0].id;
    }
    try {
      this.credentials = JSON.parse(fs.readFileSync(this.credentialsPath, 'utf8'));
    } catch {
      this.credentials = {};
    }
    try {
      this.secureStorage = safeStorage.isEncryptionAvailable();
    } catch {
      this.secureStorage = false;
    }
    this.save();
    this.saveCredentials();
  }

  atomicWrite(file, content) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, content, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  save() {
    this.atomicWrite(this.dbPath, JSON.stringify(this.data, null, 2));
  }

  saveCredentials() {
    this.atomicWrite(this.credentialsPath, JSON.stringify(this.credentials, null, 2));
  }

  get dataRef() {
    return this.data;
  }

  getSettings() {
    return this.data.settings;
  }

  updateSettings(patch) {
    this.data.settings = deepMerge(this.data.settings, patch || {});
    this.save();
    return this.data.settings;
  }

  getProfiles() {
    return this.data.profiles;
  }

  getActiveProfile() {
    return this.data.profiles.find((p) => p.id === this.data.activeProfileId) || this.data.profiles[0];
  }

  addProfile({ name, emoji, color }) {
    const profile = {
      id: makeId('prf'),
      name: String(name || 'Yeni Profil').slice(0, 40),
      emoji: String(emoji || '✨').slice(0, 8),
      color: color || '#8b9dff'
    };
    this.data.profiles.push(profile);
    this.save();
    return profile;
  }

  updateProfile(id, patch) {
    const profile = this.data.profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Profil bulunamadı.');
    for (const key of ['name', 'emoji', 'color']) {
      if (patch[key] !== undefined) profile[key] = patch[key];
    }
    this.save();
    return profile;
  }

  removeProfile(id) {
    if (this.data.profiles.length <= 1) throw new Error('En az bir profil kalmalı.');
    const idx = this.data.profiles.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Profil bulunamadı.');
    const fallback = this.data.profiles.find((p) => p.id !== id);
    this.data.accounts.forEach((a) => {
      if (a.profileId === id) a.profileId = fallback.id;
    });
    this.data.profiles.splice(idx, 1);
    if (this.data.activeProfileId === id) this.data.activeProfileId = fallback.id;
    this.save();
    return true;
  }

  setActiveProfile(id) {
    if (!this.data.profiles.some((p) => p.id === id)) throw new Error('Profil bulunamadı.');
    this.data.activeProfileId = id;
    this.save();
    return this.data.activeProfileId;
  }

  getAccounts(profileId) {
    const list = profileId
      ? this.data.accounts.filter((a) => a.profileId === profileId)
      : this.data.accounts;
    return list.map((a) => this.publicAccount(a));
  }

  getRawAccount(id) {
    return this.data.accounts.find((a) => a.id === id) || null;
  }

  publicAccount(account) {
    return {
      ...account,
      hasPassword: this.hasSecret(`account:${account.id}`),
      passwordHint: this.hasSecret(`account:${account.id}`) ? '••••••••' : ''
    };
  }

  addAccount(input) {
    const provider = input.provider || 'custom';
    const local = provider === 'xshezz' && input.localStoreOnly !== false;
    const profileId = input.profileId || this.data.activeProfileId;
    if (!this.data.profiles.some((p) => p.id === profileId)) {
      throw new Error('Geçersiz profil.');
    }
    const email = String(input.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Geçerli bir e-posta adresi girin.');
    if (this.data.accounts.some((a) => a.email.toLowerCase() === email.toLowerCase() && a.profileId === profileId)) {
      throw new Error('Bu hesap zaten bu profile ekli.');
    }
    if (!local && !String(input.imap?.host || '').trim()) {
      throw new Error('Sunucu hesabı için IMAP adresi gerekli.');
    }
    const account = {
      id: makeId('acc'),
      profileId,
      provider,
      local,
      name: String(input.name || email.split('@')[0]).slice(0, 60),
      email,
      username: String(input.username || email).trim(),
      color: input.color || PROVIDER_COLORS[provider] || PROVIDER_COLORS.custom,
      imap: {
        host: String(input.imap?.host || '').trim(),
        port: Number(input.imap?.port) || 993,
        secure: input.imap?.secure !== false,
        allowSelfSigned: Boolean(input.imap?.allowSelfSigned)
      },
      smtp: {
        host: String(input.smtp?.host || '').trim(),
        port: Number(input.smtp?.port) || 465,
        secure: input.smtp?.secure !== false,
        allowSelfSigned: Boolean(input.smtp?.allowSelfSigned)
      },
      signatureHtml: String(input.signatureHtml || '').slice(0, 4000),
      appendSent: Boolean(input.appendSent),
      localStoreOnly: local,
      createdAt: new Date().toISOString()
    };
    if (input.password) this.setSecret(`account:${account.id}`, String(input.password));
    this.data.accounts.push(account);
    this.save();
    return this.publicAccount(account);
  }

  updateAccount(id, patch) {
    const account = this.getRawAccount(id);
    if (!account) throw new Error('Hesap bulunamadı.');
    const keep = ['name', 'signatureHtml', 'appendSent', 'localStoreOnly', 'color', 'profileId'];
    for (const key of keep) {
      if (patch[key] !== undefined) account[key] = patch[key];
    }
    if (patch.password) this.setSecret(`account:${id}`, String(patch.password));
    if (patch.imap) account.imap = deepMerge(account.imap, patch.imap);
    if (patch.smtp) account.smtp = deepMerge(account.smtp, patch.smtp);
    if (patch.profileId && !this.data.profiles.some((p) => p.id === patch.profileId)) {
      throw new Error('Geçersiz profil.');
    }
    this.save();
    return this.publicAccount(account);
  }

  removeAccount(id) {
    const idx = this.data.accounts.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Hesap bulunamadı.');
    this.data.accounts.splice(idx, 1);
    this.deleteSecret(`account:${id}`);
    this.save();
    return true;
  }

  getSecret(name) {
    const blob = this.credentials[`secret:${name}`];
    if (!blob) return '';
    try {
      if (blob.startsWith('enc:')) {
        return safeStorage.decryptString(Buffer.from(blob.slice(4), 'base64'));
      }
      if (blob.startsWith('plain:')) {
        return Buffer.from(blob.slice(6), 'base64').toString('utf8');
      }
    } catch (err) {
      console.error('Secret decrypt failed:', name, err.message);
    }
    return '';
  }

  hasSecret(name) {
    return Boolean(this.credentials[`secret:${name}`]);
  }

  setSecret(name, value) {
    if (!value) {
      delete this.credentials[`secret:${name}`];
      this.saveCredentials();
      return;
    }
    let blob;
    let encrypted = false;
    try {
      if (safeStorage.isEncryptionAvailable()) {
        blob = 'enc:' + safeStorage.encryptString(String(value)).toString('base64');
        encrypted = true;
      }
    } catch {
      encrypted = false;
    }
    if (!encrypted) {
      this.secureStorage = false;
      blob = 'plain:' + Buffer.from(String(value), 'utf8').toString('base64');
    }
    this.credentials[`secret:${name}`] = blob;
    this.saveCredentials();
  }

  deleteSecret(name) {
    delete this.credentials[`secret:${name}`];
    this.saveCredentials();
  }

  publicState() {
    return {
      settings: this.data.settings,
      profiles: this.data.profiles,
      activeProfileId: this.data.activeProfileId,
      accounts: this.getAccounts(),
      secureStorage: this.secureStorage,
      secretFlags: {
        openai: this.hasSecret('ai:openai'),
        gemini: this.hasSecret('ai:gemini'),
        relay: this.hasSecret('smtp-relay-password')
      }
    };
  }

  getLocalMailDir(accountId) {
    const dir = path.join(this.baseDir, 'local-mail', accountId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  getCacheDir(accountId) {
    const dir = path.join(this.baseDir, 'cache', accountId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  exportData() {
    const clean = JSON.parse(JSON.stringify(this.data));
    return {
      exportedAt: new Date().toISOString(),
      app: 'XShezz Mail',
      version: app.getVersion(),
      data: clean,
      note: 'Şifreler ve API anahtarları bu yedeğe dâhil edilmez.'
    };
  }
}

module.exports = { Store, defaults, makeId, PROVIDER_COLORS };
