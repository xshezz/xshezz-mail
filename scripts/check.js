#!/usr/bin/env node
'use strict';

/**
 * XShezz Mail — proje sağlık denetimi
 * - Tüm JavaScript dosyalarını sözdizimi açısından denetler.
 * - Zorunlu dosyaların varlığını doğrular.
 * - preload.js içindeki IPC kanallarının ana süreçte karşılığı olduğunu kontrol eder.
 * - Renderer HTML dosyasındaki yerel varlık bağlantılarını doğrular.
 *
 * Kullanım: npm run check
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const errors = [];
const warnings = [];
const checkedJs = [];

function absolute(relative) {
  return path.join(root, relative);
}

function exists(relative) {
  return fs.existsSync(absolute(relative));
}

function read(relative) {
  return fs.readFileSync(absolute(relative), 'utf8');
}

function collectJs(dir) {
  const found = [];
  let entries;
  try {
    entries = fs.readdirSync(absolute(dir), { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectJs(relative));
    else if (entry.isFile() && /\.(?:js|mjs|cjs)$/i.test(entry.name)) found.push(relative);
  }
  return found;
}

/* ---------- 1. Zorunlu dosyalar ---------- */

const requiredFiles = [
  'package.json',
  'src/main/index.js',
  'src/main/store.js',
  'src/main/mail.js',
  'src/main/ai.js',
  'src/main/updater.js',
  'src/main/webpanel.js',
  'src/preload.js',
  'src/renderer/index.html',
  'src/renderer/app.js',
  'src/renderer/styles.css',
  'src/renderer/logo.svg',
  'src/renderer/js/icons.js',
  'site/index.html',
  'site/panel.html',
  'site/styles.css',
  'site/site.js',
  'README.md',
  'LICENSE',
  '.gitignore'
];

for (const file of requiredFiles) {
  if (!exists(file)) errors.push(`Eksik dosya: ${file}`);
}

/* ---------- 2. Sözdizimi ---------- */

const jsFiles = ['src', 'scripts', 'site'].flatMap((dir) => collectJs(dir));
for (const relative of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', absolute(relative)], {
    encoding: 'utf8',
    windowsHide: true
  });
  if (result.status !== 0) {
    errors.push(`Sözdizimi hatası: ${relative}\n${(result.stderr || '').trim()}`);
  } else {
    checkedJs.push(relative);
  }
}

/* ---------- 3. IPC kanalları ---------- */

function matchAll(source, pattern) {
  const values = new Set();
  let match;
  while ((match = pattern.exec(source))) values.add(match[1]);
  return values;
}

if (exists('src/preload.js') && exists('src/main/index.js')) {
  const preload = read('src/preload.js');
  const main = read('src/main/index.js');
  const channels = matchAll(preload, /invoke\('([^']+)'/g);
  const handled = new Set([
    ...matchAll(main, /ipcMain\.handle\('([^']+)'/g),
    ...matchAll(main, /handle\('([^']+)'/g)
  ]);
  for (const channel of channels) {
    if (!handled.has(channel)) errors.push(`IPC kanalı ana süreçte yok: ${channel}`);
  }
}

/* ---------- 4. Renderer varlıkları ---------- */

if (exists('src/renderer/index.html')) {
  const html = read('src/renderer/index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"#?]+)"/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (/^(?:https?:|data:|mailto:|javascript:)/i.test(ref)) continue;
    const relative = path.posix.normalize(path.posix.join('src/renderer', ref.replace(/^\.\//, '')));
    if (!exists(relative)) errors.push(`index.html bağlantısı bulunamadı: ${ref}`);
  }
  if (!/<meta[^>]+http-equiv="Content-Security-Policy"/i.test(html)) {
    warnings.push('index.html içinde Content-Security-Policy meta etiketi yok.');
  }
}

if (exists('site/index.html')) {
  const html = read('site/index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"#?]+)"/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (/^(?:https?:|data:|mailto:|javascript:)/i.test(ref)) continue;
    const relative = path.posix.normalize(path.posix.join('site', ref.replace(/^\.\//, '')));
    if (!exists(relative) && !ref.endsWith('/')) warnings.push(`site/index.html bağlantısı bulunamadı: ${ref}`);
  }
}

/* ---------- 5. Paket bütünlüğü ---------- */

if (exists('package.json')) {
  let pkg = null;
  try {
    pkg = JSON.parse(read('package.json'));
  } catch (err) {
    errors.push('package.json geçerli JSON değil: ' + err.message);
  }
  if (pkg) {
    if (pkg.main !== 'src/main/index.js') errors.push('package.json "main" alanı src/main/index.js olmalı.');
    if (pkg.build && pkg.build.appId !== 'com.xshezz.mail') warnings.push('Beklenmeyen appId: ' + pkg.build.appId);
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    for (const dep of ['electron', 'imapflow', 'nodemailer', 'mailparser', 'sanitize-html', 'smtp-server']) {
      if (!deps[dep]) errors.push(`package.json bağımlılığı eksik: ${dep}`);
    }
    for (const script of ['start', 'smoke', 'build', 'check']) {
      if (!pkg.scripts || !pkg.scripts[script]) errors.push(`package.json betiği eksik: ${script}`);
    }
  }
}

/* ---------- 6. İkon ---------- */

if (exists('build/icon.png')) {
  const size = fs.statSync(absolute('build/icon.png')).size;
  if (size < 8000) warnings.push(`build/icon.png çok küçük görünüyor (${size} bayt).`);
} else {
  warnings.push('build/icon.png yok — paketleme öncesi üretilmeli.');
}

/* ---------- Sonuç ---------- */

const line = '─'.repeat(58);
console.log(line);
console.log('XShezz Mail — proje denetimi');
console.log(line);
console.log(`JavaScript dosyası : ${checkedJs.length} denetlendi`);
console.log(`Uyarı              : ${warnings.length}`);
console.log(`Hata               : ${errors.length}`);

if (warnings.length) {
  console.log('\nUyarılar:');
  for (const warning of warnings) console.log('  ! ' + warning);
}
if (errors.length) {
  console.log('\nHatalar:');
  for (const error of errors) console.log('  x ' + error);
  process.exitCode = 1;
} else {
  console.log('\nTüm denetimler geçti.');
}
