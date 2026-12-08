'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ImapFlow } = require('imapflow');
const nodemailer = require('nodemailer');
const { simpleParser } = require('mailparser');
const sanitizeHtml = require('sanitize-html');

const TINY_PNG =
  'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';

const FOLDER_KINDS = {
  inbox: { order: 0, label: 'Gelen Kutusu' },
  flagged: { order: 1, label: 'Yıldızlı' },
  drafts: { order: 2, label: 'Taslaklar' },
  sent: { order: 3, label: 'Gönderilenler' },
  archive: { order: 4, label: 'Arşiv' },
  spam: { order: 5, label: 'Gereksiz' },
  trash: { order: 6, label: 'Çöp Kutusu' },
  custom: { order: 10, label: 'Klasör' }
};

const PROVIDERS = [
  {
    id: 'xshezz',
    label: 'XShezz Yerel',
    hint: 'user@mail.xshezz.com — cihazda saklanan yerel kimlik',
    color: '#8b9dff',
    local: true,
    imap: { host: 'imap.mail.xshezz.com', port: 993, secure: true },
    smtp: { host: 'smtp.mail.xshezz.com', port: 465, secure: true },
    help: 'https://github.com/xshezz/xshezz-mail#yerel-xshezz-kimliği'
  },
  {
    id: 'gmail',
    label: 'Gmail',
    hint: 'Google uygulama şifresi gerekir (2 adımlı doğrulama açık olmalı)',
    color: '#ea4335',
    imap: { host: 'imap.gmail.com', port: 993, secure: true },
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
    help: 'https://support.google.com/accounts/answer/185833'
  },
  {
    id: 'outlook',
    label: 'Outlook / Hotmail',
    hint: 'Microsoft uygulama şifresi veya uygulama erişim izni gerekebilir',
    color: '#0f9bf7',
    imap: { host: 'outlook.office365.com', port: 993, secure: true },
    smtp: { host: 'smtp.office365.com', port: 587, secure: false },
    help: 'https://support.microsoft.com/account-billing'
  },
  {
    id: 'yandex',
    label: 'Yandex Mail',
    hint: 'Yandex hesabınızda IMAP erişimini açın ve uygulama şifresi oluşturun',
    color: '#fc3f1d',
    imap: { host: 'imap.yandex.com', port: 993, secure: true },
    smtp: { host: 'smtp.yandex.com', port: 465, secure: true },
    help: 'https://yandex.com/support/mail/mail-clients/'
  },
  {
    id: 'icloud',
    label: 'iCloud Mail',
    hint: 'Apple uygulamaya özel şifresi oluşturun',
    color: '#4ea0f7',
    imap: { host: 'imap.mail.me.com', port: 993, secure: true },
    smtp: { host: 'smtp.mail.me.com', port: 587, secure: false },
    help: 'https://support.apple.com/102241'
  },
  {
    id: 'yahoo',
    label: 'Yahoo Mail',
    hint: 'Yahoo uygulama şifresi oluşturun',
    color: '#7b0099',
    imap: { host: 'imap.mail.yahoo.com', port: 993, secure: true },
    smtp: { host: 'smtp.mail.yahoo.com', port: 465, secure: true },
    help: 'https://help.yahoo.com/kb/generate-third-party-passwords-sln15241.html'
  },
  {
    id: 'proton',
    label: 'Proton Mail Bridge',
    hint: 'Proton Bridge uygulaması çalışıyor olmalı',
    color: '#6d4aff',
    imap: { host: '127.0.0.1', port: 1143, secure: false },
    smtp: { host: '127.0.0.1', port: 1025, secure: false },
    help: 'https://proton.me/support/protonmail-bridge-clients'
  },
  {
    id: 'custom',
    label: 'Diğer / IMAP + SMTP',
    hint: 'Kendi sunucu bilgilerinizi girin',
    color: '#69e2d0',
    imap: { host: '', port: 993, secure: true },
    smtp: { host: '', port: 465, secure: true },
    help: 'https://github.com/xshezz/xshezz-mail#diğer-sağlayıcılar'
  }
];

const LOCAL_FOLDERS = [
  { path: 'INBOX', name: 'Gelen Kutusu', kind: 'inbox' },
  { path: 'Drafts', name: 'Taslaklar', kind: 'drafts' },
  { path: 'Sent', name: 'Gönderilenler', kind: 'sent' },
  { path: 'Archive', name: 'Arşiv', kind: 'archive' },
  { path: 'Junk', name: 'Gereksiz', kind: 'spam' },
  { path: 'Trash', name: 'Çöp Kutusu', kind: 'trash' }
];

function folderKind(pathName, specialUse) {
  const su = String(specialUse || '').toLowerCase();
  const name = String(pathName || '').toLowerCase();
  if (su.includes('\\inbox') || name === 'inbox') return 'inbox';
  if (su.includes('\\sent') || /^(sent|sent items|sent mail|gönderilenler|gönderilmiş öğeler)$/i.test(name)) return 'sent';
  if (su.includes('\\drafts') || /^(drafts|taslaklar)$/i.test(name)) return 'drafts';
  if (su.includes('\\trash') || /^(trash|deleted|deleted items|bin|çöp kutusu|silinmiş öğeler)$/i.test(name)) return 'trash';
  if (su.includes('\\junk') || /^(junk|spam|junk email|gereksiz|gereksiz e-posta|spam e-postası)$/i.test(name)) return 'spam';
  if (su.includes('\\archive') || /^(archive|arşiv)$/i.test(name)) return 'archive';
  if (su.includes('\\all') || /^(all mail|tüm postalar|archiv)$/i.test(name)) return 'archive';
  if (su.includes('\\flagged') || /^(flagged|yıldızlı)$/i.test(name)) return 'flagged';
  return 'custom';
}

function addressList(list) {
  return (list || []).map((a) => ({ name: a.name || '', address: a.address || '' }));
}

function oneLine(text, max = 160) {
  const value = String(text || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return value.slice(0, max);
}

function hasAttachments(structure) {
  if (!structure) return false;
  if (structure.disposition === 'attachment' || structure.disposition === 'inline') {
    if (structure.disposition === 'attachment' || structure.filename) return true;
  }
  if (Array.isArray(structure.childNodes)) {
    return structure.childNodes.some((child) => hasAttachments(child));
  }
  if (Array.isArray(structure.children)) {
    return structure.children.some((child) => hasAttachments(child));
  }
  return false;
}

function stripDangerousCss(html) {
  return String(html || '').replace(/url\s*\([^)]*\)/gi, 'none');
}

function friendlyError(err) {
  const message = String(err && err.message ? err.message : err || 'Bilinmeyen hata');
  const lower = message.toLowerCase();
  if (lower.includes('authentication') || lower.includes('auth') || lower.includes('invalid credentials') || lower.includes('login failed')) {
    return 'Kimlik doğrulama başarısız. Sağlayıcı parolası yerine uygulama şifresi kullanmanız gerekebilir.';
  }
  if (lower.includes('certificate') || lower.includes('self signed')) {
    return 'TLS sertifikası doğrulanamadı. Gelişmiş ayarlardan "Kendinden imzalı sertifikaya izin ver" seçeneğini kullanın.';
  }
  if (lower.includes('enotfound') || lower.includes('getaddrinfo')) {
    return 'Sunucu adresi bulunamadı. IMAP/SMTP sunucu adreslerini kontrol edin.';
  }
  if (lower.includes('econnrefused') || lower.includes('connection not available')) {
    return 'Sunucu bağlantıyı reddetti. Adres, port ve ağ bağlantınızı kontrol edin.';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'Sunucu zaman aşımına uğradı. İnternet bağlantınızı veya güvenlik duvarını kontrol edin.';
  }
  return message;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function textToHtml(text) {
  return String(text || '')
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function safeFileName(name, fallback = 'dosya') {
  const cleaned = String(name || fallback)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 160);
  return cleaned || fallback;
}

class MailService {
  constructor(store) {
    this.store = store;
    this._detailCache = new Map();
  }

  providers() {
    return PROVIDERS;
  }

  account(id) {
    const account = this.store.getRawAccount(id);
    if (!account) throw new Error('Hesap bulunamadı.');
    return account;
  }

  password(account) {
    return this.store.getSecret(`account:${account.id}`);
  }

  cachePath(accountId, folder, key) {
    const dir = this.store.getCacheDir(accountId);
    const folderKey = crypto.createHash('sha1').update(String(folder)).digest('hex').slice(0, 16);
    const folderDir = path.join(dir, folderKey);
    fs.mkdirSync(folderDir, { recursive: true });
    return path.join(folderDir, `${key}.json`);
  }

  writeCache(accountId, folder, key, value) {
    try {
      const file = this.cachePath(accountId, folder, key);
      fs.writeFileSync(file, JSON.stringify(value), 'utf8');
    } catch (err) {
      console.warn('Cache write failed:', err.message);
    }
  }

  readCache(accountId, folder, key) {
    try {
      const file = this.cachePath(accountId, folder, key);
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  }

  localDir(account) {
    return this.store.getLocalMailDir(account.id);
  }

  localFile(account, folder) {
    const name = Buffer.from(String(folder)).toString('base64url');
    return path.join(this.localDir(account), `${name}.json`);
  }

  localRead(account, folder) {
    try {
      return JSON.parse(fs.readFileSync(this.localFile(account, folder), 'utf8'));
    } catch {
      return [];
    }
  }

  localWrite(account, folder, messages) {
    const file = this.localFile(account, folder);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(messages, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  localEnsure(account) {
    fs.mkdirSync(this.localDir(account), { recursive: true });
    for (const folder of LOCAL_FOLDERS) {
      const file = this.localFile(account, folder.path);
      if (!fs.existsSync(file)) this.localWrite(account, folder.path, []);
    }
  }

  localSummaries(account, folder) {
    return this.localRead(account, folder).map((m) => ({
      uid: m.uid,
      subject: m.subject,
      from: m.from,
      to: m.to,
      date: m.date,
      seen: Boolean(m.seen),
      flagged: Boolean(m.flagged),
      answered: Boolean(m.answered),
      hasAttachments: Boolean(m.attachments && m.attachments.length),
      size: m.size || 0,
      preview: m.preview || oneLine(m.text || m.html),
      messageId: m.messageId || '',
      folder,
      local: true
    }));
  }

  async folders(accountId) {
    const account = this.account(accountId);
    if (account.local) {
      this.localEnsure(account);
      return LOCAL_FOLDERS.map((f) => ({
        path: f.path,
        name: f.name,
        kind: f.kind,
        delimiter: '/',
        total: this.localRead(account, f.path).length,
        unseen: this.localRead(account, f.path).filter((m) => !m.seen).length,
        local: true
      }));
    }
    return this.withImap(account, async (client) => {
      const list = await client.list();
      const folders = await Promise.all(
        list
          .filter((folder) => !folder.flags || !String(folder.flags).includes('\\Noselect'))
          .map(async (folder) => {
            let total = 0;
            let unseen = 0;
            try {
              const status = await client.status(folder.path, { messages: true, unseen: true });
              total = status.messages || 0;
              unseen = status.unseen || 0;
            } catch {
              /* bazı özel klasörler durum bilgisi vermez */
            }
            const kind = folderKind(folder.path, folder.specialUse);
            return {
              path: folder.path,
              name: folder.name || folder.path,
              kind,
              delimiter: folder.delimiter || '/',
              total,
              unseen,
              specialUse: folder.specialUse || '',
              local: false
            };
          })
      );
      const merged = [];
      const seenKinds = new Set();
      for (const folder of folders) {
        // Aynı türde birden çok klasör varsa (ör. All Mail + Archive) ilkini tut.
        if (['inbox', 'sent', 'drafts', 'spam', 'trash', 'archive'].includes(folder.kind)) {
          if (seenKinds.has(folder.kind)) continue;
          seenKinds.add(folder.kind);
        }
        merged.push(folder);
      }
      merged.sort((a, b) => {
        const ao = FOLDER_KINDS[a.kind]?.order ?? 10;
        const bo = FOLDER_KINDS[b.kind]?.order ?? 10;
        if (ao !== bo) return ao - bo;
        return a.name.localeCompare(b.name, 'tr');
      });
      this.writeCache(accountId, '__folders__', 'folders', merged);
      return merged;
    }).catch((err) => {
      const cached = this.readCache(accountId, '__folders__', 'folders');
      if (cached) {
        return cached.map((f) => ({ ...f, offline: true }));
      }
      throw new Error(friendlyError(err));
    });
  }

  async listMessages(accountId, folder, options = {}) {
    const account = this.account(accountId);
    const limit = Math.min(Math.max(Number(options.limit) || 80, 10), 300);
    if (account.local) {
      this.localEnsure(account);
      const items = this.localSummaries(account, folder).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      return { messages: items.slice(0, limit), total: items.length, offline: false, local: true };
    }
    try {
      const result = await this.withImap(account, async (client) => {
        const lock = await client.getMailboxLock(folder);
        try {
          const exists = client.mailbox.exists || 0;
          if (!exists) return { messages: [], total: 0 };
          const start = Math.max(1, exists - limit + 1);
          const messages = [];
          for await (const msg of client.fetch(`${start}:*`, {
            uid: true,
            envelope: true,
            flags: true,
            size: true,
            bodyStructure: true
          })) {
            const envelope = msg.envelope || {};
            messages.push({
              uid: msg.uid,
              subject: envelope.subject || '(Konu yok)',
              from: addressList(envelope.from),
              to: addressList(envelope.to),
              date: envelope.date ? new Date(envelope.date).toISOString() : '',
              seen: msg.flags ? msg.flags.has('\\Seen') : false,
              flagged: msg.flags ? msg.flags.has('\\Flagged') : false,
              answered: msg.flags ? msg.flags.has('\\Answered') : false,
              hasAttachments: hasAttachments(msg.bodyStructure),
              size: msg.size || 0,
              preview: '',
              messageId: envelope.messageId || '',
              folder,
              local: false
            });
          }
          messages.sort((a, b) => Number(b.uid) - Number(a.uid));
          return { messages, total: exists };
        } finally {
          lock.release();
        }
      });
      this.writeCache(accountId, folder, 'list', { ...result, cachedAt: Date.now() });
      return result;
    } catch (err) {
      const cached = this.readCache(accountId, folder, 'list');
      if (cached) {
        return { ...cached, offline: true, warning: friendlyError(err) };
      }
      throw new Error(friendlyError(err));
    }
  }

  async message(accountId, folder, uid, options = {}) {
    const account = this.account(accountId);
    const key = `${folder}:${uid}:${options.allowImages ? 'img' : 'noimg'}`;
    if (this._detailCache.has(key) && Date.now() - this._detailCache.get(key).at < 60000) {
      return this._detailCache.get(key).value;
    }
    if (account.local) {
      const entry = this.localRead(account, folder).find((m) => String(m.uid) === String(uid));
      if (!entry) throw new Error('Mesaj bulunamadı.');
      const value = {
        ...entry,
        folder,
        local: true,
        html: sanitizeHtml(entry.html || textToHtml(entry.text), this.sanitizeOptions(options.allowImages, []))
      };
      return value;
    }
    const cacheKey = `msg_${uid}`;
    try {
      const parsed = await this.withImap(account, async (client) => {
        const lock = await client.getMailboxLock(folder);
        try {
          const msg = await client.fetchOne(String(uid), { uid: true, source: true, flags: true, envelope: true }, { uid: true });
          if (!msg || !msg.source) throw new Error('Mesaj bulunamadı.');
          const mail = await simpleParser(msg.source);
          return { mail, flags: msg.flags, envelope: msg.envelope };
        } finally {
          lock.release();
        }
      });
      const { mail, flags } = parsed;
      const attachments = (mail.attachments || []).map((att, index) => ({
        index,
        filename: att.filename || `ek-${index + 1}`,
        size: att.size || 0,
        contentType: att.contentType || 'application/octet-stream',
        contentId: att.contentId || '',
        contentDisposition: att.contentDisposition || 'attachment'
      }));
      let html = mail.html ? String(mail.html) : textToHtml(mail.text || '');
      html = this.inlineImages(html, mail.attachments || []);
      const safeHtml = sanitizeHtml(html, this.sanitizeOptions(options.allowImages, attachments));
      const summary = {
        subject: mail.subject || '(Konu yok)',
        from: addressList(mail.from ? mail.from.value : []),
        to: [...addressList(mail.to ? mail.to.value : []), ...addressList(mail.cc ? mail.cc.value : [])],
        cc: addressList(mail.cc ? mail.cc.value : []),
        bcc: addressList(mail.bcc ? mail.bcc.value : []),
        date: mail.date ? new Date(mail.date).toISOString() : '',
        messageId: mail.messageId || '',
        references: Array.isArray(mail.references) ? mail.references.join(' ') : mail.references || '',
        inReplyTo: mail.inReplyTo || '',
        seen: flags ? flags.has('\\Seen') : false,
        flagged: flags ? flags.has('\\Flagged') : false,
        answered: flags ? flags.has('\\Answered') : false,
        hasAttachments: attachments.length > 0,
        attachments,
        size: Buffer.byteLength(parsed.mail.raw || ''),
        text: mail.text || '',
        preview: oneLine(mail.text || safeHtml),
        html: safeHtml,
        folder,
        uid,
        local: false,
        blockedImages: !options.allowImages && /<img[^>]+(?:src|data-blocked-src)=["']?https?:\/\//i.test(String(mail.html || ''))
      };
      this.writeCache(accountId, folder, cacheKey, {
        ...summary,
        html: options.allowImages ? safeHtml : summary.html,
        cachedAt: Date.now()
      });
      this._detailCache.set(key, { at: Date.now(), value: summary });
      return summary;
    } catch (err) {
      const cached = this.readCache(accountId, folder, cacheKey);
      if (cached) {
        return { ...cached, offline: true, warning: friendlyError(err) };
      }
      throw new Error(friendlyError(err));
    }
  }

  sanitizeOptions(allowImages, attachments) {
    return {
      allowedTags: sanitizeHtml.defaults.allowedTags.concat([
        'html', 'head', 'body', 'meta', 'title', 'style', 'center', 'font', 'img', 'figure', 'figcaption', 'hr', 'u', 's'
      ]),
      allowedAttributes: {
        '*': ['style', 'class', 'align', 'width', 'height', 'bgcolor', 'dir', 'lang', 'title', 'valign'],
        a: ['href', 'name', 'target', 'rel'],
        img: ['src', 'alt', 'width', 'height', 'title', 'data-blocked-src'],
        table: ['border', 'cellpadding', 'cellspacing', 'width', 'height', 'align', 'bgcolor', 'style'],
        td: ['colspan', 'rowspan', 'width', 'height', 'align', 'valign', 'bgcolor', 'style'],
        th: ['colspan', 'rowspan', 'width', 'height', 'align', 'valign', 'bgcolor', 'style'],
        font: ['color', 'face', 'size'],
        html: ['lang', 'dir'],
        meta: ['charset', 'name', 'content']
      },
      allowedSchemes: ['http', 'https', 'mailto', 'data'],
      allowProtocolRelative: false,
      transformTags: {
        a: (tagName, attrs) => ({
          tagName,
          attribs: { ...attrs, target: '_blank', rel: 'noopener noreferrer nofollow' }
        }),
        img: (tagName, attrs) => {
          if (attrs.style) attrs.style = stripDangerousCss(attrs.style);
          const src = String(attrs.src || '');
          if (/^https?:\/\//i.test(src)) {
            if (!allowImages) {
              attrs['data-blocked-src'] = src;
              attrs.src = TINY_PNG;
            }
          } else if (!/^data:image\//i.test(src) && src !== TINY_PNG) {
            delete attrs.src;
          }
          return { tagName, attribs: attrs };
        }
      },
      disallowedTagsMode: 'discard',
      allowedStyles: {
        '*': {
          color: [/^.*$/],
          'background-color': [/^.*$/],
          'font-size': [/^.*$/],
          'font-family': [/^.*$/],
          'font-weight': [/^.*$/],
          'text-align': [/^.*$/],
          'text-decoration': [/^.*$/],
          padding: [/^.*$/],
          margin: [/^.*$/],
          width: [/^.*$/],
          'max-width': [/^.*$/],
          height: [/^.*$/],
          'max-height': [/^.*$/],
          border: [/^.*$/],
          'border-radius': [/^.*$/],
          display: [/^none$/, /^block$/, /^inline/, /^table/, /^flex/],
          'line-height': [/^.*$/],
          'letter-spacing': [/^.*$/],
          'vertical-align': [/^.*$/],
          'word-break': [/^.*$/],
          'white-space': [/^.*$/]
        }
      }
    };
  }

  inlineImages(html, attachments) {
    let out = String(html);
    for (const att of attachments) {
      const cid = String(att.cid || att.contentId || '').replace(/[<>]/g, '');
      if (!cid || !att.content || att.content.length > 2.5 * 1024 * 1024) continue;
      const dataUrl = `data:${att.contentType || 'image/png'};base64,${att.content.toString('base64')}`;
      out = out.split(`cid:${cid}`).join(dataUrl);
      out = out.split(`cid:${encodeURIComponent(cid)}`).join(dataUrl);
    }
    return out;
  }

  async withImap(account, fn) {
    if (!account.imap || !account.imap.host) throw new Error('IMAP sunucusu yapılandırılmamış.');
    const password = this.password(account);
    if (!password) throw new Error('Bu hesap için kayıtlı parola yok. Hesabı yeniden düzenleyin.');
    const client = new ImapFlow({
      host: account.imap.host,
      port: Number(account.imap.port) || 993,
      secure: account.imap.secure !== false,
      auth: {
        user: account.username || account.email,
        pass: password
      },
      logger: false,
      tls: {
        rejectUnauthorized: !account.imap.allowSelfSigned,
        servername: account.imap.host
      },
      socketTimeout: 45000,
      greetingTimeout: 20000
    });
    client.on('error', (err) => {
      console.warn(`IMAP (${account.email}):`, err.message);
    });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      try {
        await client.logout();
      } catch {
        try {
          client.close();
        } catch {
          /* yoksay */
        }
      }
    }
  }

  async setFlags(accountId, folder, uids, flags, add = true) {
    const account = this.account(accountId);
    const ids = (uids || []).map(String);
    if (!ids.length) return { ok: true, changed: 0 };
    if (account.local) {
      const messages = this.localRead(account, folder);
      let changed = 0;
      for (const msg of messages) {
        if (!ids.includes(String(msg.uid))) continue;
        for (const flag of flags) {
          const key = flag === '\\Seen' ? 'seen' : flag === '\\Flagged' ? 'flagged' : flag === '\\Answered' ? 'answered' : null;
          if (key) {
            msg[key] = add;
            changed += 1;
          }
        }
      }
      this.localWrite(account, folder, messages);
      return { ok: true, changed };
    }
    return this.withImap(account, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        if (add) await client.messageFlagsAdd(ids, flags, { uid: true });
        else await client.messageFlagsRemove(ids, flags, { uid: true });
        return { ok: true, changed: ids.length };
      } finally {
        lock.release();
      }
    }).catch((err) => {
      throw new Error(friendlyError(err));
    });
  }

  async findFolder(account, kind) {
    const folders = await this.folders(account.id);
    return folders.find((f) => f.kind === kind) || null;
  }

  async moveMessages(accountId, folder, uids, targetPath) {
    const account = this.account(accountId);
    const ids = (uids || []).map(String);
    if (!ids.length) return { ok: true };
    if (account.local) {
      const source = this.localRead(account, folder);
      const moved = [];
      const remaining = [];
      for (const msg of source) {
        if (ids.includes(String(msg.uid))) {
          msg.folder = targetPath;
          moved.push(msg);
        } else {
          remaining.push(msg);
        }
      }
      this.localWrite(account, folder, remaining);
      if (moved.length) {
        const target = this.localRead(account, targetPath);
        this.localWrite(account, targetPath, [...moved, ...target]);
      }
      return { ok: true, moved: moved.length, target: targetPath };
    }
    return this.withImap(account, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        await client.messageMove(ids, targetPath, { uid: true });
        return { ok: true, moved: ids.length, target: targetPath };
      } finally {
        lock.release();
      }
    }).catch((err) => {
      throw new Error(friendlyError(err));
    });
  }

  async permanentDelete(accountId, folder, uids) {
    const account = this.account(accountId);
    const ids = (uids || []).map(String);
    if (!ids.length) return { ok: true };
    if (account.local) {
      const remaining = this.localRead(account, folder).filter((m) => !ids.includes(String(m.uid)));
      this.localWrite(account, folder, remaining);
      return { ok: true, deleted: ids.length };
    }
    return this.withImap(account, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        await client.messageDelete(ids, { uid: true });
        return { ok: true, deleted: ids.length };
      } finally {
        lock.release();
      }
    }).catch((err) => {
      throw new Error(friendlyError(err));
    });
  }

  async emptyFolder(accountId, folder) {
    const account = this.account(accountId);
    if (account.local) {
      this.localWrite(account, folder, []);
      return { ok: true, emptied: true };
    }
    return this.withImap(account, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        const exists = client.mailbox.exists || 0;
        if (!exists) return { ok: true, emptied: true, count: 0 };
        await client.messageDelete('1:*', { uid: false });
        return { ok: true, emptied: true, count: exists };
      } finally {
        lock.release();
      }
    }).catch((err) => {
      throw new Error(friendlyError(err));
    });
  }

  async markAllRead(accountId, folder) {
    const account = this.account(accountId);
    if (account.local) {
      const list = this.localRead(account, folder).map((m) => ({ ...m, seen: true }));
      this.localWrite(account, folder, list);
      return { ok: true };
    }
    return this.withImap(account, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        const exists = client.mailbox.exists || 0;
        if (!exists) return { ok: true };
        await client.messageFlagsAdd('1:*', ['\\Seen'], { uid: false });
        return { ok: true };
      } finally {
        lock.release();
      }
    }).catch((err) => {
      throw new Error(friendlyError(err));
    });
  }

  async performAction(accountId, payload) {
    const account = this.account(accountId);
    const { action, folder, uids, targetPath } = payload || {};
    const ids = (uids || []).map(String);
    if (!action) throw new Error('İşlem belirtilmedi.');
    if (action === 'read' || action === 'unread') {
      return this.setFlags(accountId, folder, ids, ['\\Seen'], action === 'read');
    }
    if (action === 'flag' || action === 'unflag') {
      return this.setFlags(accountId, folder, ids, ['\\Flagged'], action === 'flag');
    }
    if (action === 'move') {
      if (!targetPath) throw new Error('Hedef klasör belirtilmedi.');
      return this.moveMessages(accountId, folder, ids, targetPath);
    }
    if (action === 'spam') {
      const target = await this.findFolder(account, 'spam');
      if (!target) throw new Error('Gereksiz (spam) klasörü bulunamadı.');
      return this.moveMessages(accountId, folder, ids, target.path);
    }
    if (action === 'archive') {
      const target = await this.findFolder(account, 'archive');
      if (!target) throw new Error('Arşiv klasörü bulunamadı.');
      return this.moveMessages(accountId, folder, ids, target.path);
    }
    if (action === 'trash') {
      if (folderKind(folder, '') === 'trash') return this.permanentDelete(accountId, folder, ids);
      const target = await this.findFolder(account, 'trash');
      if (!target) throw new Error('Çöp kutusu klasörü bulunamadı.');
      return this.moveMessages(accountId, folder, ids, target.path);
    }
    if (action === 'delete') {
      if (folderKind(folder, '') === 'trash') return this.permanentDelete(accountId, folder, ids);
      const target = await this.findFolder(account, 'trash');
      if (!target) return this.permanentDelete(accountId, folder, ids);
      return this.moveMessages(accountId, folder, ids, target.path);
    }
    if (action === 'empty') {
      return this.emptyFolder(accountId, folder);
    }
    if (action === 'markAllRead') {
      return this.markAllRead(accountId, folder);
    }
    throw new Error('Bilinmeyen işlem: ' + action);
  }

  validateAddresses(addresses) {
    const list = String(addresses || '')
      .split(/[,;]/)
      .map((a) => a.trim())
      .filter(Boolean);
    const invalid = list.filter((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a));
    if (invalid.length) throw new Error('Geçersiz e-posta adresi: ' + invalid.join(', '));
    return list;
  }

  buildMailOptions(account, payload) {
    const to = this.validateAddresses(payload.to);
    if (!to.length) throw new Error('En az bir alıcı girin.');
    const cc = this.validateAddresses(payload.cc);
    const bcc = this.validateAddresses(payload.bcc);
    const attachments = (payload.attachments || [])
      .filter((a) => a && a.path && fs.existsSync(a.path))
      .map((a) => ({ filename: a.name || path.basename(a.path), path: a.path }));
    return {
      from: { name: account.name || account.email, address: account.email },
      to,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      subject: String(payload.subject || '(Konu yok)'),
      text: payload.text || oneLine(payload.html, 5000),
      html: payload.html || undefined,
      attachments,
      messageId: payload.messageId || undefined,
      inReplyTo: payload.inReplyTo || undefined,
      references: payload.references ? String(payload.references).split(/\s+/) : undefined
    };
  }

  async saveLocalMessage(account, folder, payload, extra = {}) {
    this.localEnsure(account);
    const messages = this.localRead(account, folder);
    const uid = messages.reduce((max, m) => Math.max(max, Number(m.uid) || 0), 0) + 1;
    const copiedAttachments = [];
    for (const att of payload.attachments || []) {
      if (!att || !att.path || !fs.existsSync(att.path)) continue;
      const attDir = path.join(this.localDir(account), 'attachments', String(uid));
      fs.mkdirSync(attDir, { recursive: true });
      const target = path.join(attDir, safeFileName(att.name || path.basename(att.path)));
      try {
        fs.copyFileSync(att.path, target);
        copiedAttachments.push({
          filename: path.basename(target),
          size: fs.statSync(target).size,
          contentType: att.contentType || 'application/octet-stream',
          path: target
        });
      } catch (err) {
        console.warn('Ek kopyalanamadı:', err.message);
      }
    }
    const record = {
      uid,
      subject: String(payload.subject || '(Konu yok)'),
      from: [{ name: account.name, address: account.email }],
      to: String(payload.to || '')
        .split(/[,;]/)
        .map((a) => a.trim())
        .filter(Boolean)
        .map((address) => ({ name: '', address })),
      cc: [],
      bcc: [],
      date: new Date().toISOString(),
      seen: true,
      flagged: false,
      answered: false,
      messageId: payload.messageId || `<${crypto.randomUUID()}@mail.xshezz.com>`,
      html: payload.html || textToHtml(payload.text),
      text: payload.text || '',
      preview: oneLine(payload.text || payload.html),
      size: Buffer.byteLength(payload.html || payload.text || ''),
      attachments: copiedAttachments,
      folder,
      local: true,
      draft: Boolean(extra.draft),
      ...extra
    };
    messages.unshift(record);
    this.localWrite(account, folder, messages);
    return { ok: true, local: true, uid, messageId: record.messageId, folder };
  }

  async saveDraft(accountId, payload) {
    const account = this.account(accountId);
    if (account.local) {
      const saved = await this.saveLocalMessage(account, 'Drafts', payload, { seen: true, draft: true });
      return { ...saved, folder: 'Drafts', draft: true };
    }
    const folders = await this.folders(accountId);
    const draftsFolder = folders.find((f) => f.kind === 'drafts');
    if (!draftsFolder) throw new Error('Taslaklar klasörü bulunamadı.');
    const mail = this.buildMailOptions(account, payload);
    const MailComposer = require('nodemailer/lib/mail-composer');
    const composer = new MailComposer(mail);
    const raw = await new Promise((resolve, reject) => {
      composer.compile().build((err, message) => (err ? reject(err) : resolve(message)));
    });
    return this.withImap(account, async (client) => {
      const result = await client.append(draftsFolder.path, raw, ['\\Draft'], new Date());
      return { ok: true, draft: true, folder: draftsFolder.path, uid: result?.uid || null };
    }).catch((err) => {
      throw new Error(friendlyError(err));
    });
  }

  async send(accountId, payload) {
    const account = this.account(accountId);
    const password = this.password(account);
    const localOnly = account.local && (account.localStoreOnly !== false || !account.smtp || !account.smtp.host);
    if (localOnly) {
      const saved = await this.saveLocalMessage(account, 'Sent', payload, { seen: true, localDelivery: true });
      return { ...saved, storedLocally: true, note: 'SMTP kullanılmadı; mesaj cihazda gönderilmiş olarak saklandı.' };
    }
    if (!password) throw new Error('SMTP için kayıtlı parola yok. Hesabı yeniden düzenleyin.');
    if (!account.smtp || !account.smtp.host) throw new Error('SMTP sunucusu yapılandırılmamış.');
    const options = this.buildMailOptions(account, payload);
    const transporter = nodemailer.createTransport({
      host: account.smtp.host,
      port: Number(account.smtp.port) || 465,
      secure: account.smtp.secure !== false,
      auth: { user: account.username || account.email, pass: password },
      tls: { rejectUnauthorized: !account.smtp.allowSelfSigned },
      connectionTimeout: 30000,
      greetingTimeout: 20000,
      socketTimeout: 60000
    });
    let info;
    try {
      info = await transporter.sendMail(options);
    } catch (err) {
      throw new Error(friendlyError(err));
    } finally {
      try {
        transporter.close();
      } catch {
        /* yoksay */
      }
    }
    let appended = false;
    if (account.appendSent) {
      try {
        const folders = await this.folders(accountId);
        const sentFolder = folders.find((f) => f.kind === 'sent');
        if (sentFolder) {
          const MailComposer = require('nodemailer/lib/mail-composer');
          const raw = await new Promise((resolve, reject) => {
            new MailComposer(options).compile().build((err, message) => (err ? reject(err) : resolve(message)));
          });
          await this.withImap(account, async (client) => {
            await client.append(sentFolder.path, raw, ['\\Seen'], new Date());
          });
          appended = true;
        }
      } catch (err) {
        console.warn('Gönderilen kopyası eklenemedi:', err.message);
      }
    }
    if (account.local) {
      await this.saveLocalMessage(account, 'Sent', payload, { seen: true, localDelivery: false });
    }
    return {
      ok: true,
      messageId: info.messageId,
      accepted: info.accepted || [],
      rejected: info.rejected || [],
      appended,
      local: false
    };
  }

  async saveAttachment(accountId, folder, uid, index, targetPath) {
    const account = this.account(accountId);
    if (account.local) {
      const entry = this.localRead(account, folder).find((m) => String(m.uid) === String(uid));
      const att = entry && (entry.attachments || [])[Number(index)];
      if (!att || !att.path || !fs.existsSync(att.path)) throw new Error('Ek dosyası bulunamadı.');
      fs.copyFileSync(att.path, targetPath);
      return { ok: true, path: targetPath };
    }
    return this.withImap(account, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) throw new Error('Mesaj bulunamadı.');
        const mail = await simpleParser(msg.source);
        const att = (mail.attachments || [])[Number(index)];
        if (!att) throw new Error('Ek dosyası bulunamadı.');
        fs.writeFileSync(targetPath, att.content);
        return { ok: true, path: targetPath };
      } finally {
        lock.release();
      }
    }).catch((err) => {
      throw new Error(friendlyError(err));
    });
  }

  async testDraft(draft, passwordOverride) {
    const account = { ...draft };
    if (!account.email) throw new Error('E-posta adresi gerekli.');
    const password = passwordOverride || '';
    if (account.provider === 'xshezz' && account.localStoreOnly !== false) {
      return { ok: true, local: true, message: 'Yerel XShezz kimliği hazır. Mesajlar cihazınızda saklanacak.' };
    }
    if (!password) throw new Error('Test için parola gerekli.');
    const result = { ok: true, imap: '', smtp: '' };
    if (account.imap && account.imap.host) {
      const client = new ImapFlow({
        host: account.imap.host,
        port: Number(account.imap.port) || 993,
        secure: account.imap.secure !== false,
        auth: { user: account.username || account.email, pass: password },
        logger: false,
        tls: { rejectUnauthorized: !account.imap.allowSelfSigned },
        socketTimeout: 25000,
        greetingTimeout: 15000
      });
      try {
        await client.connect();
        result.imap = 'ok';
      } catch (err) {
        throw new Error('IMAP: ' + friendlyError(err));
      } finally {
        try {
          await client.logout();
        } catch {
          /* yoksay */
        }
      }
    }
    if (account.smtp && account.smtp.host) {
      const transporter = nodemailer.createTransport({
        host: account.smtp.host,
        port: Number(account.smtp.port) || 465,
        secure: account.smtp.secure !== false,
        auth: { user: account.username || account.email, pass: password },
        tls: { rejectUnauthorized: !account.smtp.allowSelfSigned },
        connectionTimeout: 25000
      });
      try {
        await transporter.verify();
        result.smtp = 'ok';
      } catch (err) {
        throw new Error('SMTP: ' + friendlyError(err));
      } finally {
        try {
          transporter.close();
        } catch {
          /* yoksay */
        }
      }
    }
    if (!result.imap && !result.smtp) {
      throw new Error('Sunucu bilgileri eksik. IMAP veya SMTP adresi girin.');
    }
    return result;
  }

  async unreadSummary() {
    const accounts = this.store.getAccounts();
    const summary = [];
    for (const account of accounts) {
      try {
        const folders = await this.folders(account.id);
        const inbox = folders.find((f) => f.kind === 'inbox');
        summary.push({ accountId: account.id, inbox: inbox?.unseen || 0 });
      } catch {
        summary.push({ accountId: account.id, inbox: 0, error: true });
      }
    }
    return summary;
  }
}

module.exports = { MailService, PROVIDERS, friendlyError, folderKind };
