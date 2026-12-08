'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app } = require('electron');

function json(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(body);
}

function safeTokenEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

class WebPanelService {
  constructor({ store, mail, ai }) {
    this.store = store;
    this.mail = mail;
    this.ai = ai;
    this.server = null;
    this.status = { running: false, host: '127.0.0.1', port: 4377, error: '' };
    this.panelHtml = '';
  }

  getSettings() {
    return this.store.getSettings().web;
  }

  panelPath() {
    return path.join(app.getAppPath(), 'site', 'panel.html');
  }

  loadPanelHtml() {
    try {
      this.panelHtml = fs.readFileSync(this.panelPath(), 'utf8');
    } catch (err) {
      this.panelHtml =
        '<!doctype html><html lang="tr"><meta charset="utf-8"><title>XShezz Mail Web Panel</title>' +
        '<body style="font-family:system-ui;background:#0b0d18;color:#fff;padding:40px">' +
        '<h1>XShezz Mail</h1><p>Web panel dosyası bulunamadı (site/panel.html).</p></body></html>';
      console.warn('Panel HTML yüklenemedi:', err.message);
    }
  }

  info() {
    const settings = this.getSettings();
    const host = settings.bindLan ? '0.0.0.0' : '127.0.0.1';
    const localUrl = `http://127.0.0.1:${settings.port}/`;
    return {
      enabled: Boolean(settings.enabled),
      running: this.status.running,
      host,
      port: settings.port,
      bindLan: Boolean(settings.bindLan),
      token: settings.token,
      url: localUrl,
      error: this.status.error
    };
  }

  async start() {
    await this.stop();
    const settings = this.getSettings();
    if (!settings.enabled) {
      this.status = { running: false, host: '127.0.0.1', port: settings.port, error: '' };
      return this.info();
    }
    this.loadPanelHtml();
    const host = settings.bindLan ? '0.0.0.0' : '127.0.0.1';
    this.server = http.createServer((req, res) => {
      this.handle(req, res).catch((err) => {
        console.error('Web panel hatası:', err);
        if (!res.headersSent) json(res, 500, { ok: false, error: err.message || 'Sunucu hatası' });
        else res.end();
      });
    });
    this.server.on('error', (err) => {
      this.status = { running: false, host, port: settings.port, error: err.message };
      console.error('Web panel başlatılamadı:', err.message);
    });
    await new Promise((resolve) => {
      this.server.once('listening', () => {
        this.status = { running: true, host, port: settings.port, error: '' };
        resolve();
      });
      this.server.listen(Number(settings.port), host);
      setTimeout(() => {
        if (!this.status.running) resolve();
      }, 1200);
    });
    return this.info();
  }

  async stop() {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    await new Promise((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 800);
    });
    this.status = { ...this.status, running: false };
  }

  cors(req, res) {
    const origin = req.headers.origin || '*';
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-XShezz-Token');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  authorized(req, url) {
    const header = String(req.headers.authorization || '');
    let token = '';
    if (header.toLowerCase().startsWith('bearer ')) token = header.slice(7).trim();
    if (!token) token = String(req.headers['x-xshezz-token'] || '');
    if (!token) token = url.searchParams.get('token') || '';
    return safeTokenEqual(token, this.getSettings().token);
  }

  async readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > 1024 * 1024) {
          reject(new Error('İstek çok büyük.'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new Error('Geçersiz JSON gövdesi.'));
        }
      });
      req.on('error', reject);
    });
  }

  async handle(req, res) {
    this.cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    if (url.pathname === '/' || url.pathname === '/panel' || url.pathname === '/panel.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      return res.end(this.panelHtml || '<h1>XShezz Mail</h1>');
    }
    if (url.pathname === '/api/ping') {
      return json(res, 200, {
        ok: true,
        app: 'XShezz Mail',
        version: app.getVersion(),
        authRequired: true,
        message: 'Erişim belirteci ile bağlanın.'
      });
    }
    if (!url.pathname.startsWith('/api/')) {
      return json(res, 404, { ok: false, error: 'Bulunamadı.' });
    }
    if (this.getSettings().enabled === false) {
      return json(res, 403, { ok: false, error: 'Web paneli kapalı.' });
    }
    if (!this.authorized(req, url)) {
      return json(res, 401, { ok: false, error: 'Geçersiz veya eksik erişim belirteci.' });
    }
    const method = req.method || 'GET';

    if (method === 'GET' && url.pathname === '/api/bootstrap') {
      const publicState = this.store.publicState();
      return json(res, 200, {
        ok: true,
        app: 'XShezz Mail',
        version: app.getVersion(),
        profiles: publicState.profiles,
        accounts: publicState.accounts.map((a) => ({
          id: a.id,
          name: a.name,
          email: a.email,
          color: a.color,
          provider: a.provider,
          local: a.local,
          profileId: a.profileId
        })),
        activeProfileId: publicState.activeProfileId,
        settings: {
          appName: publicState.settings.appName,
          theme: publicState.settings.theme
        },
        ai: this.ai.status(),
        webPanel: this.info()
      });
    }

    if (method === 'GET' && url.pathname === '/api/ai/status') {
      return json(res, 200, { ok: true, ai: this.ai.status() });
    }

    if (method === 'GET' && url.pathname === '/api/folders') {
      const accountId = url.searchParams.get('account');
      if (!accountId) return json(res, 400, { ok: false, error: 'account parametresi gerekli.' });
      const folders = await this.mail.folders(accountId);
      return json(res, 200, { ok: true, folders });
    }

    if (method === 'GET' && url.pathname === '/api/messages') {
      const accountId = url.searchParams.get('account');
      const folder = url.searchParams.get('folder') || 'INBOX';
      const limit = Number(url.searchParams.get('limit')) || 50;
      if (!accountId) return json(res, 400, { ok: false, error: 'account parametresi gerekli.' });
      const result = await this.mail.listMessages(accountId, folder, { limit });
      return json(res, 200, { ok: true, ...result });
    }

    if (method === 'GET' && url.pathname === '/api/message') {
      const accountId = url.searchParams.get('account');
      const folder = url.searchParams.get('folder') || 'INBOX';
      const uid = url.searchParams.get('uid');
      const images = url.searchParams.get('images') === '1';
      if (!accountId || !uid) return json(res, 400, { ok: false, error: 'account ve uid gerekli.' });
      const message = await this.mail.message(accountId, folder, uid, { allowImages: images });
      return json(res, 200, { ok: true, message });
    }

    if (method === 'POST' && url.pathname === '/api/send') {
      const body = await this.readBody(req);
      if (!body.accountId) return json(res, 400, { ok: false, error: 'accountId gerekli.' });
      const account = this.store.getRawAccount(body.accountId);
      if (!account) return json(res, 404, { ok: false, error: 'Hesap bulunamadı.' });
      const result = await this.mail.send(body.accountId, {
        to: String(body.to || '').slice(0, 2000),
        cc: String(body.cc || '').slice(0, 2000),
        bcc: String(body.bcc || '').slice(0, 2000),
        subject: String(body.subject || '').slice(0, 500),
        text: String(body.text || '').slice(0, 200000),
        html: body.html ? String(body.html).slice(0, 300000) : '',
        attachments: []
      });
      return json(res, 200, { ok: true, result });
    }

    if (method === 'POST' && url.pathname === '/api/action') {
      const body = await this.readBody(req);
      if (!body.accountId || !body.folder || !body.action) {
        return json(res, 400, { ok: false, error: 'accountId, folder ve action gerekli.' });
      }
      const allowed = new Set(['read', 'unread', 'flag', 'unflag', 'delete', 'spam', 'archive', 'trash', 'empty', 'markAllRead']);
      if (!allowed.has(body.action)) return json(res, 400, { ok: false, error: 'Bu işlem web panelinde desteklenmiyor.' });
      const uids = Array.isArray(body.uids) ? body.uids.slice(0, 500).map(String) : [];
      if (!['empty', 'markAllRead'].includes(body.action) && !uids.length) {
        return json(res, 400, { ok: false, error: 'Seçili e-posta yok.' });
      }
      const result = await this.mail.performAction(body.accountId, {
        action: body.action,
        folder: String(body.folder),
        uids
      });
      return json(res, 200, { ok: true, result });
    }

    if (method === 'POST' && url.pathname === '/api/ai/chat') {
      const body = await this.readBody(req);
      const messages = (Array.isArray(body.messages) ? body.messages : [])
        .slice(-10)
        .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 8000) }))
        .filter((m) => m.content);
      if (!messages.length) return json(res, 400, { ok: false, error: 'Mesaj yok.' });
      const system = String(
        body.system ||
          'XShezz Mail web panelinde yardımcı bir e-posta asistanısın. Türkçe, kısa ve net yanıt ver. Kullanıcı senden e-posta işlemi isterse, bunu panelde e-postaları seçip işlem düğmeleriyle yapabileceğini söyle.'
      ).slice(0, 3000);
      const result = await this.ai.chat({ messages, system, temperature: 0.4, maxTokens: 900 });
      return json(res, 200, { ok: true, ...result });
    }

    return json(res, 404, { ok: false, error: 'API uç noktası bulunamadı.' });
  }
}

module.exports = { WebPanelService };
