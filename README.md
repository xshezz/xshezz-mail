# XShezz Mail

Camsı (glassmorphism) tasarımlı, çok profilli, yapay zekâ destekli ve tamamen açık kaynak bir masaüstü e-posta istemcisi.

Windows, Linux ve macOS üzerinde çalışır. Gmail, Outlook, Yandex ve standart IMAP/SMTP sunan tüm sağlayıcılarla oturum açabilir; dilerseniz `kullanıcı@mail.xshezz.com` biçiminde yerel bir kimlikle çevrimdışı çalışabilir. Yanında gelen web paneli sayesinde telefonunuzdan veya aynı ağdaki başka bir cihazdan e-postalarınıza erişebilirsiniz.

> **Durum:** v1.0.0 — ilk kararlı sürüm. Arayüz Türkçe, kaynak kodu MIT lisanslıdır.

![XShezz Mail koyu tema](site/screens/app-dark.png)

## Özellikler

- **Camsı arayüz:** beyaz/siyah tema, değiştirilebilir vurgu renkleri, duvar kâğıdı, cam yoğunluğu, köşe yuvarlaklığı, yazı ölçeği ve yoğunluk modu.
- **Çoklu profil ve hesap:** her profil kendi hesaplarını, klasörlerini ve ayarlarını taşır. Profiller arasında tek tıkla geçin.
- **Sağlayıcı hazır ayarları:** Gmail, Outlook/Hotmail, Yandex, Yahoo, iCloud, Proton Mail Bridge ve özel IMAP/SMTP.
- **Yerel posta kimliği:** `xshezz@mail.xshezz.com` gibi bir adresle yerel gelen kutusu, taslaklar, gönderilenler, arşiv, gereksiz ve çöp kutusu.
- **Klasör yönetimi:** gelen kutusu, yıldızlı, taslaklar, gönderilenler, arşiv, gereksiz ve çöp kutusu; özel klasörler dâhil.
- **İleti işlemleri:** okundu/okunmadı, yıldızlama, arşivleme, gereksiz işaretleme, çöp kutusuna taşıma, kalıcı silme, toplu seçim, tümünü okundu işaretleme ve çöp kutusunu boşaltma.
- **Okuyucu:** HTML e-posta görünümü, uzak görselleri varsayılan olarak engelleme, ek listesi, yanıtlama ve iletme.
- **Arama:** konu, gönderen ve önizleme metni üzerinde anlık filtreleme.
- **Yapay zekâ:** sohbet, yanıt taslağı, e-posta özeti ve doğal dil komutlarıyla ileti seçme/taşıma/silme planlama.
- **AI sağlayıcıları:** OpenAI, Google Gemini, yerel Ollama ve anahtar gerektirmeyen deneysel ücretsiz mod (Pollinations).
- **Uygulama içi güncelleme:** “Yeni güncelleme var!” bildirimi, sürüm notları, ilerleme çubuğu ve “Hemen İndir” akışı. GitHub Releases sayfasına gitmek gerekmez.
- **Web paneli:** masaüstü uygulamasının içinden açılan, belirteçle korunan yerel panel. Telefon uyumlu liste, okuyucu, beste ve AI sohbeti.
- **Gizlilik:** parolalar ve API anahtarları işletim sisteminin güvenli depolamasıyla (`safeStorage`) şifrelenir; uzak görseller varsayılan olarak yüklenmez.
- **Açık kaynak:** MIT lisansı, tek komutla çalıştırma ve GitHub Actions ile çok platformlu paketleme.

## Ekran görüntüleri

| Koyu tema | Açık tema |
| --- | --- |
| ![Koyu tema](site/screens/app-dark.png) | ![Açık tema](site/screens/app-light.png) |

## Hızlı başlangıç

Gereksinimler: Node.js 20 veya üzeri, npm.

```bash
git clone https://github.com/xshezz/xshezz-mail.git
cd xshezz-mail
npm install
npm start
```

Geliştirme modu (DevTools açık):

```bash
npm run dev
```

Proje sağlık denetimi:

```bash
npm run check
```

Duman testi (Electron penceresini açar, temel akışları doğrular ve kapanır):

```bash
npm run smoke
```

## Paketleme

```bash
npm run build:win     # Windows: NSIS kurulum + taşınabilir EXE
npm run build:linux   # Linux: AppImage + deb
npm run build:mac     # macOS: evrensel (Intel + Apple Silicon) DMG + zip
```

Çıktılar `dist/` klasörüne yazılır. Uygulama ikonunu yeniden üretmek için:

```bash
npm run icon
```

Paketler kod imzasızdır. Windows SmartScreen ve macOS Gatekeeper ilk açılışta uyarı gösterebilir. macOS’ta uygulamayı sağ tıklayıp **Aç** seçeneğiyle başlatabilirsiniz.

## Hesap ekleme

1. **Ayarlar → Hesaplar → Hesap ekle** yolunu izleyin.
2. Sağlayıcıyı seçin veya özel IMAP/SMTP bilgilerini girin.
3. Gmail, Outlook ve Yandex gibi sağlayıcılarda normal parola yerine **uygulama şifresi** kullanmanız gerekir.
4. Sunucu sertifikası kendinden imzalıysa gelişmiş ayarlardan ilgili seçeneği açın.

Uygulama OAuth akışı yerine uygulama şifresi akışını kullanır. Bu bilinçli bir tercihtir: kendi sunucunuzu veya istemci kimliğinizi kurmadan tüm sağlayıcılarda çalışır ve hesap bilgileri yalnızca cihazınızda kalır.

### `mail.xshezz.com` hakkında dürüst not

Uygulama, `kullanıcı@mail.xshezz.com` biçimindeki yerel adresi bir **kimlik ve çevrimdışı saklama** katmanı olarak kullanır. Bu adresle gerçek İnternet e-postası alıp göndermek için `xshezz.com` alan adına DNS, MX, SPF, DKIM ve bir SMTP/IMAP sunucusu kurulması gerekir. Bu depo yalnızca masaüstü istemcisini içerir; posta sunucusu içermez.

Gerçek posta gönderimi için Gmail, Outlook, Yandex veya kendi IMAP/SMTP hesabınızı ekleyin. Yerel kimlik ise denemeler, notlar ve çevrimdışı arşiv için çalışmaya devam eder.

## Yapay zekâ

**Ayarlar → Yapay Zekâ** bölümünden sağlayıcı seçilir:

| Sağlayıcı | Anahtar | Not |
| --- | --- | --- |
| Ücretsiz (Pollinations) | Gerekmez | Deneysel; hız ve kullanılabilirlik değişebilir. Varsayılan seçenektir. |
| OpenAI | Gerekir | `gpt-4o-mini` ve uyumlu modeller. |
| Google Gemini | Gerekir | `gemini-2.0-flash` ve uyumlu modeller. |
| Ollama | Gerekmez | Tamamen yerel; Ollama servisinin çalışıyor olması gerekir. |

> Depoda gömülü bir OpenAI veya Gemini API anahtarı **yoktur** ve olamaz. Anahtarlar yalnızca sizin cihazınızda, işletim sisteminin güvenli deposunda tutulur. Ücretsiz modun “deneysel” olarak işaretlenmesinin nedeni budur.

AI, doğal dil komutlarını eylemlere dönüştürebilir. Örneğin “son 20 gereksiz postayı sil” dediğinizde bir plan üretir; siz onayladıktan sonra seçim ve taşıma işlemleri uygulanır. AI’ın kendi başına onaysız kalıcı silme yapması engellenmiştir.

## Web paneli

Masaüstü uygulamasında **Ayarlar → Web Paneli** bölümünü açın:

1. Paneli başlatın.
2. Gösterilen adresi ve erişim belirtecini kopyalayın.
3. Telefon veya aynı ağdaki başka bir cihazdan adresi açın.
4. Belirteci girin.

Panel varsayılan olarak yalnızca yerel ağda dinler ve her istekte belirteç doğrular. Belirteci kimseyle paylaşmayın. Panelin İnternet’e açılması önerilmez.

`site/panel.html` tek başına çalışan bir dosyadır; masaüstü uygulaması bu dosyayı kendi yerel sunucusundan sunar. GitHub Pages üzerindeki kopya yalnızca tanıtım amaçlıdır, çünkü panelin çalışması için masaüstü uygulamasının API’sine aynı makineden/ağdan erişmesi gerekir.

## Güncellemeler

Uygulama açılışta ve altı saatte bir GitHub Releases API’sini kontrol eder. Daha yeni bir sürüm varsa üstte “Yeni güncelleme var!” bildirimi görünür. **Hemen İndir** düğmesi platforma uygun kurulum dosyasını indirir, ardından kurulumu başlatır.

- İndirme ve kurulum sırasında `%APPDATA%\XShezz Mail` (Windows), `~/Library/Application Support/XShezz Mail` (macOS) veya `~/.config/XShezz Mail` (Linux) klasörü korunur.
- Güncelleme sonrasında hesaplar, profiller ve ayarlar yerinde kalır.
- Özel bir güncelleme sunucusu kullanmak için **Ayarlar → Güncellemeler → Manifest URL** alanına kendi JSON adresinizi girebilirsiniz.
- GitHub Releases API’si yerine bir manifest kullanıyorsanız beklenen biçim:

```json
{
  "version": "1.2.0",
  "name": "XShezz Mail 1.2.0",
  "notes": "Değişiklikler…",
  "publishedAt": "2026-01-01T00:00:00Z",
  "htmlUrl": "https://example.com/downloads",
  "assets": [
    { "name": "XShezz-Mail-Setup-1.2.0.exe", "url": "https://example.com/XShezz-Mail-Setup-1.2.0.exe", "size": 123456789 }
  ]
}
```

## Mimari

```
src/
  main/
    index.js      Electron ana süreci, IPC, demo ve duman testleri
    store.js      Profil, hesap, ayar ve şifreli gizli veri yönetimi
    mail.js       IMAP/SMTP, yerel posta, klasör ve ileti işlemleri
    ai.js         Sağlayıcılar, sohbet ve komut planlayıcı
    updater.js    GitHub/manifest güncelleme kontrolü ve indirme
    webpanel.js   Yerel HTTP panel sunucusu
  preload.js      contextBridge API’si
  renderer/       Arayüz (vanilla ES modülleri + CSS)
site/             Tanıtım sayfası ve tek dosyalık web paneli
scripts/          Sağlık denetimi ve ikon üretici
build/            Uygulama ikonu
```

Teknoloji seçimleri:

- **Electron + vanilla JavaScript/CSS.** React veya derleme adımı yok; kaynak dosyaları doğrudan çalışır.
- **imapflow / nodemailer / mailparser** ile IMAP ve SMTP.
- **sanitize-html** ile e-posta HTML’i temizlenir; uzak görseller gizlilik için engellenir.
- **smtp-server** yalnızca yerel test ve duman testi için kullanılır.
- **safeStorage** ile parola ve API anahtarları şifrelenir. Şifreleme kullanılamıyorsa uygulama bunu açıkça bildirir.

## Gizlilik ve güvenlik

- Parolalar ve API anahtarları JSON veritabanına düz metin olarak yazılmaz; `credentials.json` içinde işletim sistemi anahtarıyla şifrelenir.
- E-posta HTML’i temizlenir, iframe `sandbox` ile gösterilir, uzak görseller varsayılan olarak engellenir.
- Web paneli belirteç doğrulaması yapar; belirteç olmadan API yanıt vermez.
- Güncellemeler yalnızca HTTPS üzerinden indirilir.
- Hiçbir analitik, telemetri veya reklam kitaplığı yoktur.
- AI kullanırken e-posta içeriği seçtiğiniz sağlayıcıya gönderilebilir. **Ayarlar → Yapay Zekâ → E-posta bağlamını paylaş** seçeneğini kapatarak bunu sınırlayabilirsiniz.

## Yol haritası

- Gerçek `mail.xshezz.com` posta sunucusu ve DNS/MX kurulumu (bu depo kapsamında değil).
- Takvim ve kişiler.
- PGP/S/MIME desteği.
- Artımlı çevrimdışı senkronizasyon.
- İsteğe bağlı kod imzalama ve otomatik mağaza dağıtımı.

## Katkı

1. Çatal oluşturun.
2. Anlamlı bir dal açın: `git checkout -b ozellik/yeni-sey`.
3. Değişikliklerinizi yapın ve `npm run check` çalıştırın.
4. Pull request gönderin.

Büyük değişikliklerden önce bir issue açarak yaklaşımı tartışmanız önerilir.

## Lisans

MIT © 2026 xshezz. Ayrıntılar için [LICENSE](LICENSE) dosyasına bakın.

---

**XShezz Mail** — cam gibi şeffaf, açık kaynak, sizin kontrolünüzde.
