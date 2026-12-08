'use strict';

const PROVIDER_LABELS = {
  free: 'Yerleşik Ücretsiz AI',
  openai: 'OpenAI / ChatGPT',
  gemini: 'Google Gemini',
  ollama: 'Ollama (yerel)'
};

const ALLOWED_ACTIONS = new Set([
  'read',
  'unread',
  'flag',
  'unflag',
  'delete',
  'spam',
  'archive',
  'trash',
  'empty',
  'markAllRead'
]);

function normalize(value) {
  return String(value || '')
    .toLocaleLowerCase('tr')
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function splitWords(text) {
  return normalize(text)
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function senderText(message) {
  return (message.from || []).map((f) => `${f.name || ''} ${f.address || ''}`).join(' ');
}

function truncate(text, max) {
  const value = String(text || '');
  return value.length > max ? value.slice(0, max) + '…' : value;
}

async function fetchWithTimeout(url, options, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return response;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('AI isteği zaman aşımına uğradı.');
    throw new Error('AI servisine bağlanılamadı: ' + err.message);
  } finally {
    clearTimeout(timer);
  }
}

async function readError(response) {
  let detail = '';
  try {
    const text = await response.text();
    try {
      const data = JSON.parse(text);
      detail = data.error?.message || data.message || data.error || text;
    } catch {
      detail = text;
    }
  } catch {
    detail = '';
  }
  return `AI servisi ${response.status} hatası döndürdü${detail ? ': ' + truncate(String(detail), 240) : '.'}`;
}

function makeSystemPrompt(userSystem) {
  return (
    String(userSystem || '') +
    '\n\nKimliğin: XShezz Mail uygulamasının yardımcı e-posta asistanı. Türkçe, kısa ve net yanıt ver. ' +
    'Kullanıcının e-posta içeriğini yalnızca istenen görevi yerine getirmek için kullan. ' +
    'Asla uydurma bilgi verme; verilmeyen bir e-postayı özetleme.'
  ).trim();
}

class AIService {
  constructor(store) {
    this.store = store;
  }

  settings() {
    return this.store.getSettings().ai;
  }

  status() {
    const ai = this.settings();
    return {
      provider: ai.provider,
      label: PROVIDER_LABELS[ai.provider] || ai.provider,
      available: true,
      hasOpenAIKey: this.store.hasSecret('ai:openai'),
      hasGeminiKey: this.store.hasSecret('ai:gemini'),
      model:
        ai.provider === 'openai'
          ? ai.openaiModel
          : ai.provider === 'gemini'
            ? ai.geminiModel
            : ai.provider === 'ollama'
              ? ai.ollamaModel
              : ai.freeModel
    };
  }

  async chat({ messages = [], system = '', temperature = 0.4, maxTokens = 1100 } = {}) {
    const ai = this.settings();
    const provider = ai.provider || 'free';
    if (!Array.isArray(messages) || messages.length === 0) throw new Error('Mesaj yok.');
    if (provider === 'openai') return this.openAICompatible({ messages, system, temperature, maxTokens, ai, key: this.store.getSecret('ai:openai') });
    if (provider === 'gemini') return this.gemini({ messages, system, temperature, maxTokens, ai, key: this.store.getSecret('ai:gemini') });
    if (provider === 'ollama') return this.ollama({ messages, system, temperature, ai });
    return this.free({ messages, system, temperature, ai });
  }

  async openAICompatible({ messages, system, temperature, maxTokens, ai, key, baseUrl, model }) {
    const urlBase = String(baseUrl || ai.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const useKey = key !== undefined ? key : this.store.getSecret('ai:openai');
    if (!useKey) throw new Error('OpenAI API anahtarı ayarlanmamış. Ayarlar → Yapay Zekâ bölümünden ekleyin.');
    const body = {
      model: model || ai.openaiModel || 'gpt-4o-mini',
      messages: [
        ...(system ? [{ role: 'system', content: String(system) }] : []),
        ...messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }))
      ],
      temperature,
      max_tokens: maxTokens
    };
    const response = await fetchWithTimeout(`${urlBase}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${useKey}`
      },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(await readError(response));
    const data = await response.json();
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error('OpenAI boş yanıt döndürdü.');
    return { text: String(text).trim(), provider: 'openai', model: body.model };
  }

  async gemini({ messages, system, temperature, maxTokens, ai, key }) {
    if (!key) throw new Error('Gemini API anahtarı ayarlanmamış. Ayarlar → Yapay Zekâ bölümünden ekleyin.');
    const model = ai.geminiModel || 'gemini-2.0-flash';
    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.content || '') }]
    }));
    const body = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens
      }
    };
    if (system) body.systemInstruction = { parts: [{ text: String(system) }] };
    const response = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }
    );
    if (!response.ok) throw new Error(await readError(response));
    const data = await response.json();
    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (!text) {
      const blockReason = data.promptFeedback?.blockReason;
      throw new Error(blockReason ? `Gemini yanıtı engelledi: ${blockReason}` : 'Gemini boş yanıt döndürdü.');
    }
    return { text, provider: 'gemini', model };
  }

  async ollama({ messages, system, temperature, ai }) {
    const base = String(ai.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const response = await fetchWithTimeout(
      `${base}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: ai.ollamaModel || 'llama3.1',
          stream: false,
          options: { temperature },
          messages: [
            ...(system ? [{ role: 'system', content: String(system) }] : []),
            ...messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }))
          ]
        })
      },
      120000
    );
    if (!response.ok) throw new Error(await readError(response));
    const data = await response.json();
    if (!data.message?.content) throw new Error('Ollama boş yanıt döndürdü.');
    return { text: String(data.message.content).trim(), provider: 'ollama', model: ai.ollamaModel };
  }

  async free({ messages, system, temperature, ai }) {
    const endpoint = ai.freeEndpoint || 'https://text.pollinations.ai/openai';
    const model = ai.freeModel || 'openai';
    const body = {
      model,
      messages: [
        ...(system ? [{ role: 'system', content: String(system) }] : []),
        ...messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }))
      ],
      temperature
    };
    try {
      const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Referer: 'https://github.com/xshezz/xshezz-mail',
          'User-Agent': 'XShezz-Mail/1.0'
        },
        body: JSON.stringify(body)
      }, 70000);
      if (!response.ok) throw new Error(await readError(response));
      const text = await response.text();
      let result = '';
      try {
        const data = JSON.parse(text);
        result = data.choices?.[0]?.message?.content || data.text || '';
      } catch {
        result = text;
      }
      if (result && result.trim()) {
        return { text: result.trim(), provider: 'free', model, experimental: true };
      }
      throw new Error('Ücretsiz AI boş yanıt döndürdü.');
    } catch (primaryError) {
      // POST desteklenmezse basit GET uç noktasına düş.
      try {
        const prompt = [
          system ? String(system) : '',
          ...messages.map((m) => `${m.role === 'assistant' ? 'Asistan' : 'Kullanıcı'}: ${m.content}`)
        ]
          .filter(Boolean)
          .join('\n\n');
        const url = `https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=${encodeURIComponent(model)}`;
        const response = await fetchWithTimeout(url, { headers: { 'User-Agent': 'XShezz-Mail/1.0' } }, 70000);
        if (!response.ok) throw new Error(await readError(response));
        const text = (await response.text()).trim();
        if (!text) throw new Error('Ücretsiz AI boş yanıt döndürdü.');
        return { text, provider: 'free', model, experimental: true };
      } catch {
        throw new Error(
          'Yerleşik ücretsiz AI şu anda yanıt veremedi. Ayarlar → Yapay Zekâ bölümünden kendi OpenAI, Gemini anahtarınızı ya da yerel Ollama modelinizi kullanabilirsiniz. (' +
            truncate(primaryError.message, 180) +
            ')'
        );
      }
    }
  }

  async test() {
    const result = await this.chat({
      messages: [{ role: 'user', content: 'Yalnızca "OK" yaz.' }],
      system: 'Kısa yanıt ver.',
      temperature: 0,
      maxTokens: 12
    });
    return { ok: true, ...result };
  }

  parseJsonLoose(text) {
    const raw = String(text || '').trim();
    try {
      return JSON.parse(raw);
    } catch {
      /* devam */
    }
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }

  localPlan(request) {
    const text = normalize(request.text);
    const folderPath = request.folder?.path || 'INBOX';
    const folderKind = request.folder?.kind || 'inbox';
    const folders = request.folders || [];
    const messages = request.messages || [];
    const findFolder = (kind) => folders.find((f) => f.kind === kind);

    if (/(spam|gereksiz|junk).*(boşalt|temizle|sil|kaldır)|(boşalt|temizle|sil).*(spam|gereksiz|junk)/.test(text)) {
      const spam = folders.find((f) => f.kind === 'spam');
      if (!spam) return { reply: 'Gereksiz (spam) klasörü bulunamadı.', actions: [], source: 'rules' };
      return {
        reply: `“${spam.name}” klasöründeki tüm e-postalar kalıcı olarak silinecek.`,
        actions: [
          {
            action: 'empty',
            folderPath: spam.path,
            uids: [],
            destructive: true,
            description: `${spam.name} klasörünü boşalt (${spam.total || 0} e-posta)`
          }
        ],
        source: 'rules'
      };
    }

    if (/(çöp|trash|silinmiş).*(boşalt|temizle)|(boşalt|temizle).*(çöp|trash)/.test(text)) {
      const trash = folders.find((f) => f.kind === 'trash');
      if (!trash) return { reply: 'Çöp kutusu klasörü bulunamadı.', actions: [], source: 'rules' };
      return {
        reply: `“${trash.name}” kalıcı olarak boşaltılacak. Bu işlem geri alınamaz.`,
        actions: [
          {
            action: 'empty',
            folderPath: trash.path,
            uids: [],
            destructive: true,
            description: `${trash.name} klasörünü boşalt (${trash.total || 0} e-posta)`
          }
        ],
        source: 'rules'
      };
    }

    if (/(tüm|bütün|hepsi).*(okundu|okunmuş).*(işaretle|yap)|(okundu|okunmuş).*(işaretle)/.test(text)) {
      return {
        reply: `“${request.folder?.name || 'Geçerli klasör'}” içindeki tüm e-postalar okundu olarak işaretlenecek.`,
        actions: [
          {
            action: 'markAllRead',
            folderPath,
            uids: [],
            description: `Tüm e-postaları okundu işaretle (${request.folder?.name || folderPath})`
          }
        ],
        source: 'rules'
      };
    }

    const wantsDelete = /(sil|temizle|kaldır|çöpe at)/.test(text);
    const wantsSpam = /(spam|gereksiz)/.test(text);
    const wantsArchive = /(arşiv|archive)/.test(text);
    const wantsRead = /(okundu işaretle)/.test(text);
    const wantsUnread = /(okunmadı|okunmamış)/.test(text);
    const wantsFlag = /(yıldızla|işaretle)/.test(text);

    let targets = [];
    let explanation = '';

    if (/(okunmamış|okunmadı).*(sil|spam|arşiv)/.test(text)) {
      targets = messages.filter((m) => !m.seen);
      explanation = 'okunmamış e-postalar';
    } else if (/(yıldızlı|yıldızlanmış|işaretli).*(arşivle|sil|spam)/.test(text)) {
      targets = messages.filter((m) => m.flagged);
      explanation = 'yıldızlı e-postalar';
    } else if (/(son|latest)\s+(\d+)/.test(text)) {
      const count = Number(text.match(/(?:son|latest)\s+(\d+)/)[1]) || 1;
      targets = [...messages].sort((a, b) => Number(b.uid) - Number(a.uid)).slice(0, count);
      explanation = `son ${count} e-posta`;
    } else if (/(hepsi|tümü|tüm mailler|bütün mailler)/.test(text) && (wantsDelete || wantsSpam || wantsArchive)) {
      targets = messages;
      explanation = 'bu klasördeki tüm e-postalar';
    } else {
      const quoted = text.match(/["“']([^"”']{2,80})["”']/);
      let keyword = quoted ? quoted[1] : '';
      if (!keyword) {
        const senderPatterns = [
          /(?:gönderen|kimden|from)\s*:?\s*([a-z0-9._%+@\s-]{2,60})/,
          /([a-z0-9._%+@ -]{2,45})(?:'|’)?(?:dan|den|tan|ten)\s+(?:gelen|gönderilen|yollanan)/,
          /([a-z0-9._%+@ -]{2,45})\s+(?:adlı|isimli)\s+(?:kişiden|hesaptan)/
        ];
        for (const pattern of senderPatterns) {
          const match = text.match(pattern);
          if (match) {
            keyword = match[1];
            break;
          }
        }
      }
      if (!keyword) {
        const match = text.match(
          /([a-z0-9._%+@ -]{2,45})\s*(?:ile ilgili|hakkında|konulu|içeren)\s*(?:olan\s*)?(?:mailleri|e-postaları|postaları|mesajları|olanları)?/
        );
        if (match) keyword = match[1];
      }
      if (!keyword) {
        const match = text.match(/([a-z0-9._%+@ -]{2,45})\s+(?:maillerini|e-postalarını|postalarını|mesajlarını)\s+(sil|spam|arşivle|okundu|okunmadı)/);
        if (match) keyword = match[1];
      }
      if (keyword) {
        const words = splitWords(keyword).filter(
          (w) =>
            w.length > 1 &&
            ![
              'tüm',
              'tum',
              'bütün',
              'butun',
              'gelen',
              'gelenler',
              'gelenleri',
              'olan',
              'olanlar',
              'olanları',
              'mailler',
              'mailleri',
              'mail',
              'e-posta',
              'postaları',
              'mesajları',
              'sil',
              'silmek',
              'temizle',
              'spam',
              'çöp',
              'cop',
              'arşivle',
              'arşiv',
              'arsiv',
              'okundu',
              'okunmadı',
              'işaretle',
              'taşı',
              'gönderilen',
              'kimden',
              'from',
              'ile',
              'ilgili'
            ].includes(w)
        );
        if (words.length) {
          targets = messages.filter((m) => {
            const haystack = normalize(`${senderText(m)} ${m.subject || ''}`);
            return words.every((w) => haystack.includes(w));
          });
          explanation = `“${keyword.trim()}” ile eşleşen e-postalar`;
        }
      }
    }

    if (!targets.length) {
      return {
        reply:
          'Komutu tam anlayamadım. Örnekler: “Amazon’dan gelenleri spam’a taşı”, “spam klasörünü boşalt”, “son 3 maili sil”, “bu klasördeki her şeyi okundu işaretle”.',
        actions: [],
        source: 'rules',
        suggestAI: true
      };
    }

    let action = 'read';
    if (wantsDelete) action = 'delete';
    else if (wantsSpam) action = 'spam';
    else if (wantsArchive) action = 'archive';
    else if (wantsUnread) action = 'unread';
    else if (wantsRead) action = 'read';
    else if (wantsFlag) action = 'flag';

    const targetFolder =
      action === 'spam' ? findFolder('spam') : action === 'archive' ? findFolder('archive') : action === 'delete' ? findFolder('trash') : null;
    if (action === 'spam' && !targetFolder) {
      return { reply: 'Gereksiz (spam) klasörü bulunamadı.', actions: [], source: 'rules' };
    }
    if (action === 'archive' && !targetFolder) {
      return { reply: 'Arşiv klasörü bulunamadı.', actions: [], source: 'rules' };
    }

    if ((action === 'read' || action === 'flag' || action === 'unread') && !wantsRead && !wantsFlag && !wantsUnread) {
      action = 'delete';
    }

    const actionLabels = {
      delete: folderKind === 'trash' ? 'kalıcı olarak sil' : "çöp kutusuna taşı",
      spam: "gereksiz klasörüne taşı",
      archive: 'arşivle',
      read: 'okundu işaretle',
      unread: 'okunmadı işaretle',
      flag: 'yıldızla'
    };

    return {
      reply: `${targets.length} e-posta bulundu (${explanation}). Seçilenlere ${actionLabels[action]} işlemi uygulanacak.`,
      actions: [
        {
          action,
          folderPath,
          uids: targets.map((m) => String(m.uid)),
          destructive: action === 'delete' && folderKind === 'trash',
          description: `${targets.length} e-postayı ${actionLabels[action]}`
        }
      ],
      source: 'rules'
    };
  }

  async aiPlan(request) {
    const ai = this.settings();
    const provider = ai.provider;
    if (!ai.shareEmailContext) throw new Error('AI e-posta bağlamı paylaşımı ayarlardan kapatılmış.');
    const messages = (request.messages || []).slice(0, 70);
    const folder = request.folder || {};
    const folders = request.folders || [];
    const table = messages
      .map(
        (m) =>
          `${m.uid} | ${truncate((m.from || []).map((f) => `${f.name || ''} <${f.address || ''}>`).join(', '), 80)} | ${truncate(m.subject, 100)} | ${m.seen ? 'okundu' : 'okunmadı'}`
      )
      .join('\n');
    const folderInfo = folders.map((f) => `${f.kind}: ${f.path}`).join('\n');
    const system = [
      'Sen XShezz Mail için bir e-posta işlem planlayıcısısın.',
      'Kullanıcının isteğini yalnızca aşağıdaki mevcut klasör ve mesajlarla yerine getir.',
      'Yalnızca geçerli JSON döndür. Markdown, kod bloğu veya açıklama ekleme.',
      'Şema: {"reply":"kısa Türkçe açıklama","actions":[{"action":"delete|spam|archive|trash|read|unread|flag|unflag|empty|markAllRead","uids":["..."],"description":"..."}]}',
      'Kurallar:',
      '- Sadece listedeki uid değerlerini kullan.',
      '- Emin değilsen actions boş dizi olsun.',
      '- Silme işlemi için "delete", gereksiz için "spam", arşiv için "archive" kullan.',
      '- Kullanıcı tüm klasörü boşaltmak isterse action "empty" ve uids boş olsun; bu durumda folderPath mevcut klasör olmalı.',
      '- Mevcut klasör: ' + (folder.path || 'INBOX') + ' (' + (folder.kind || 'inbox') + ')',
      'Klasörler:',
      folderInfo,
      'Mesajlar (uid | gönderen | konu | durum):',
      table || '(mesaj yok)'
    ].join('\n');
    const result = await this.chat({
      system,
      messages: [
        {
          role: 'user',
          content: `İstek: ${request.text}\n\nSadece JSON döndür.`
        }
      ],
      temperature: 0.1,
      maxTokens: 700
    });
    const parsed = this.parseJsonLoose(result.text);
    if (!parsed || !Array.isArray(parsed.actions)) {
      return { reply: result.text, actions: [], source: 'ai', provider };
    }
    const validUids = new Set(messages.map((m) => String(m.uid)));
    const actions = [];
    for (const raw of parsed.actions) {
      if (!raw || !ALLOWED_ACTIONS.has(raw.action)) continue;
      const uids = (raw.uids || []).map(String).filter((uid) => validUids.has(uid));
      if (['empty', 'markAllRead'].includes(raw.action)) {
        actions.push({
          action: raw.action,
          folderPath: folder.path || 'INBOX',
          uids: [],
          destructive: false,
          description: truncate(raw.description || 'Tüm klasör işlemi', 140)
        });
        continue;
      }
      if (!uids.length) continue;
      actions.push({
        action: raw.action,
        folderPath: folder.path || 'INBOX',
        uids,
        destructive: raw.action === 'trash' && folder.kind === 'trash',
        description: truncate(raw.description || `${uids.length} e-posta işlemi`, 140)
      });
    }
    return {
      reply: truncate(parsed.reply || 'İşlem planı hazır.', 500),
      actions,
      source: 'ai',
      provider
    };
  }

  async command(request) {
    if (!request || !request.text) throw new Error('Komut metni boş.');
    const local = this.localPlan(request);
    if (local.actions.length) return local;
    const ai = this.settings();
    if (ai.provider === 'free' || this.store.hasSecret('ai:openai') || this.store.hasSecret('ai:gemini')) {
      try {
        const plan = await this.aiPlan(request);
        if (plan.actions.length) return plan;
        if (plan.reply) return { ...local, reply: plan.reply, source: plan.source, provider: plan.provider };
      } catch (err) {
        return {
          ...local,
          reply: local.reply + ' (AI planlayıcı: ' + truncate(err.message, 160) + ')',
          error: err.message
        };
      }
    }
    return local;
  }
}

module.exports = { AIService, PROVIDER_LABELS };
