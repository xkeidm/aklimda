import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const KOK = fileURLToPath(new URL('..', import.meta.url));

function iki(n) {
  return String(n).padStart(2, '0');
}

function bugun() {
  const d = new Date();
  return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
}

function miniDepo(t) {
  const kok = mkdtempSync(join(tmpdir(), 'aklimda-ozellik-'));
  const ev = mkdtempSync(join(tmpdir(), 'aklimda-ozellik-ev-'));
  t.after(() => {
    for (const p of [kok, ev]) rmSync(p, { recursive: true, force: true });
  });
  for (const d of [
    'araclar', 'kayitlar/oturumlar', 'kayitlar/bilgi', 'kayitlar/wiki/konular',
    'kayitlar/wiki/kaynaklar', 'kayitlar/konusmalar', 'kayitlar/profil', 'kayitlar/sistem',
    'kararlar', 'projeler', 'sablonlar', 'gelen',
  ]) mkdirSync(join(kok, d), { recursive: true });
  cpSync(join(KOK, 'araclar/aklimda.mjs'), join(kok, 'araclar/aklimda.mjs'));
  cpSync(join(KOK, 'package.json'), join(kok, 'package.json'));
  writeFileSync(join(kok, 'beyin.json'), '{"bicim":1}\n', 'utf8');
  return { kok, ev };
}

function calistir(kok, ev, args) {
  const r = spawnSync(process.execPath, [join(kok, 'araclar/aklimda.mjs'), ...args], {
    cwd: kok,
    encoding: 'utf8',
    env: { ...process.env, HOME: ev, USERPROFILE: ev },
    timeout: 30000,
  });
  return { kod: r.status ?? -1, out: r.stdout ?? '', err: r.stderr ?? '' };
}

function yaz(kok, rel, icerik) {
  const hedef = join(kok, rel);
  mkdirSync(dirname(hedef), { recursive: true });
  writeFileSync(hedef, icerik, 'utf8');
}

test('blok YAML proje filtresi ve arama açıklaması', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kayitlar/bilgi/blok.md', [
    '---', 'tur: bilgi', 'projeler:', '  - atolye', '---', '# Blok', '', 'zeytin deneyi.', 'API tasarımı burada.',
  ].join('\n'));
  yaz(kok, 'kayitlar/bilgi/baska.md', '---\ntur: bilgi\nprojeler: [baska]\n---\n# Başka\n\nzeytin deneyi.\n');
  const r = calistir(kok, ev, ['ara', 'zeytin', '--proje', 'atolye']);
  assert.equal(r.kod, 0, r.out + r.err);
  assert.match(r.out, /blok\.md/);
  assert.doesNotMatch(r.out, /baska\.md/);
  assert.match(r.out, /Kökler:.*zeytin/);
  assert.match(r.out, /Kapsam: proje=atolye/);
  const api = calistir(kok, ev, ['ara', 'api']);
  assert.equal(api.kod, 0, api.out + api.err);
  assert.match(api.out, /eşleşen: api/);
  assert.match(api.out, /API tasarımı burada/);
});

test('wikilink geçerli hedefler ve kod blokları temiz geçer; kırık hedef uyarır', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kayitlar/bilgi/hedef.md', '# Hedef\n');
  yaz(kok, 'kayitlar/bilgi/not.md', [
    '# Not',
    'Bkz. [[hedef]] ve [[hedef|takma]] ve [[#Not]].',
    '',
    '```md',
    '[[kod-icindeki-yok]]',
    '```',
    '',
    '`[[satir-icindeki-yok]]`',
  ].join('\n'));
  const temiz = calistir(kok, ev, ['dogrula']);
  assert.equal(temiz.kod, 0, temiz.out + temiz.err);
  assert.match(temiz.out, /uyarı yok/);
  yaz(kok, 'kayitlar/bilgi/not.md', '# Not\n\nBkz. [[olmayan-hedef|takma]].\n');
  const kirik = calistir(kok, ev, ['dogrula']);
  assert.equal(kirik.kod, 2, kirik.out + kirik.err);
  assert.match(kirik.out, /kırık bağlantı/);
  assert.match(kirik.out, /olmayan-hedef/);
});

test('wiki kaynağı guncelleme tarihinden sonra değişince dogrula uyarır', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kayitlar/wiki/kaynaklar/k.md', '# Kaynak\n');
  const eski = [
    '---', 'tarih: 2026-01-01', 'tur: bilgi', 'guncelleme: 2000-01-01',
    'kaynaklar: [kayitlar/wiki/kaynaklar/k.md]', '---', '# Eski konu',
  ].join('\n');
  yaz(kok, 'kayitlar/wiki/konular/eski.md', eski);
  const stale = calistir(kok, ev, ['dogrula']);
  assert.equal(stale.kod, 2, stale.out + stale.err);
  assert.match(stale.out, /eski\.md.*değişti/);
  yaz(kok, 'kayitlar/wiki/konular/eski.md', eski.replace('guncelleme: 2000-01-01', `guncelleme: ${bugun()}`));
  const taze = calistir(kok, ev, ['dogrula']);
  assert.equal(taze.kod, 0, taze.out + taze.err);
  assert.match(taze.out, /uyarı yok/);
});

test('dört backtick çiti, yorumlu blok YAML ve ek hedefleri doğru denetlenir', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kayitlar/bilgi/2026.01.01.md', '# Tarihli\n');
  yaz(kok, 'kayitlar/bilgi/resim.png', 'png');
  yaz(kok, 'kayitlar/bilgi/not.md', [
    '# Not',
    '',
    '````md',
    '```js',
    '[[sanat-ornegi-yok]]',
    '```',
    '````',
    'Ek: ![[resim.png]] ve [[2026.01.01]].',
  ].join('\n'));
  const temiz = calistir(kok, ev, ['dogrula']);
  assert.equal(temiz.kod, 0, temiz.out + temiz.err);
  yaz(kok, 'kayitlar/bilgi/not.md', '# Not\n\n![[eksik.png]]\n');
  const kirik = calistir(kok, ev, ['dogrula']);
  assert.equal(kirik.kod, 2, kirik.out + kirik.err);
  assert.match(kirik.out, /eksik\.png/);
  yaz(kok, 'kayitlar/bilgi/yorumlu.md', [
    '---', 'tur: bilgi', 'projeler:', '  # yorum', '  - atolye', '---', '# Yorumlu', '', 'zeytin kaydı.',
  ].join('\n'));
  const arama = calistir(kok, ev, ['ara', 'zeytin', '--proje', 'atolye']);
  assert.equal(arama.kod, 0, arama.out + arama.err);
  assert.match(arama.out, /yorumlu\.md/);
});

test('durakli kelime snippet satırını yanlış seçmez', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kayitlar/bilgi/not.md', '# Not\n\nveri tabanı notu.\nAPI tasarımı satırı burada.\n');
  const r = calistir(kok, ev, ['ara', 'api ve tasarım']);
  assert.equal(r.kod, 0, r.out + r.err);
  assert.match(r.out, /API tasarımı satırı burada/);
  assert.doesNotMatch(r.out, /veri tabanı notu/);
});

test('kontrol eski veya bozuk indeksi 0 belge diye göstermez', (t) => {
  const { kok, ev } = miniDepo(t);
  mkdirSync(join(kok, '.calisma'), { recursive: true });
  writeFileSync(join(kok, '.calisma/indeks.json'), '{"surum":1,"belgeler":{}}', 'utf8');
  const eski = calistir(kok, ev, ['kontrol']);
  assert.match(eski.out, /Arama indeksi: eski sürüm/);
  assert.doesNotMatch(eski.out, /Arama indeksi: 0 belge/);
  writeFileSync(join(kok, '.calisma/indeks.json'), '{bozuk', 'utf8');
  const bozuk = calistir(kok, ev, ['kontrol']);
  assert.match(bozuk.out, /Arama indeksi: okunamadı/);
});

test('wiki kaynağı çalışma ağacında değişince mtime ile uyarır', { skip: spawnSync('git', ['--version']).status !== 0 }, (t) => {
  const { kok, ev } = miniDepo(t);
  const git = (...args) => {
    const r = spawnSync('git', args, {
      cwd: kok,
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  git('init', '-q', '-b', 'main');
  const kaynak = join(kok, 'kayitlar/wiki/kaynaklar/k.md');
  yaz(kok, 'kayitlar/wiki/kaynaklar/k.md', '# Kaynak\n');
  yaz(kok, 'kayitlar/wiki/konular/k.md', [
    '---', 'tarih: 2026-01-01', 'tur: bilgi', `guncelleme: ${bugun()}`,
    'kaynaklar: [kayitlar/wiki/kaynaklar/k.md]', '---', '# Konu',
  ].join('\n'));
  git('add', '-A');
  git('commit', '-q', '-m', 'ilk');
  const temiz = calistir(kok, ev, ['dogrula']);
  assert.equal(temiz.kod, 0, temiz.out + temiz.err);
  writeFileSync(kaynak, '# Kaynak\n\nkirli değişiklik\n', 'utf8');
  const ileri = new Date(Date.now() + 2 * 86400000);
  utimesSync(kaynak, ileri, ileri);
  const kirli = calistir(kok, ev, ['dogrula']);
  assert.equal(kirli.kod, 2, kirli.out + kirli.err);
  assert.match(kirli.out, /konular\/k\.md.*değişti/);
});

test('kontrol yedek kapsamı ve tanı bölümünü salt okunur gösterir', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kayitlar/bilgi/not.md', '# Not\n');
  const r = calistir(kok, ev, ['kontrol']);
  assert.match(r.out, /Yedek kapsamı ve tanı/);
  assert.match(r.out, /Git: depo yok/);
  assert.match(r.out, /Arama indeksi:/);
  assert.equal(existsSync(join(kok, '.calisma')), false, 'kontrol/.calisma oluşturmamalı');
});

test('yerine_gecer: eski karar context/DURUM/ara dışında kalır, yerine geçen görünür', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kararlar/2026-12-16-z-eski.md', [
    '---', 'tarih: 2026-12-16', 'tur: karar', 'projeler: [atolye]', '---',
    '# Eski karar', '', 'zeytin konusunda eski yol.',
  ].join('\n'));
  yaz(kok, 'kararlar/2026-12-16-a-yeni.md', [
    '---', 'tarih: 2026-12-16', 'tur: karar', 'projeler: [atolye]',
    'yerine_gecer: 2026-12-16-z-eski.md', '---',
    '# Yeni karar', '', 'zeytin konusunda yeni yol.',
  ].join('\n'));
  const ctx = calistir(kok, ev, ['context', '--proje', 'atolye']);
  assert.equal(ctx.kod, 0, ctx.out + ctx.err);
  assert.match(ctx.out, /Yeni karar/);
  assert.doesNotMatch(ctx.out, /Eski karar/);
  const durum = calistir(kok, ev, ['durum']);
  assert.equal(durum.kod, 0, durum.out + durum.err);
  assert.match(durum.out, /Yeni karar/);
  assert.doesNotMatch(durum.out, /Eski karar/);
  const arama = calistir(kok, ev, ['ara', 'zeytin']);
  assert.equal(arama.kod, 0, arama.out + arama.err);
  assert.match(arama.out, /2026-12-16-a-yeni\.md/);
  assert.doesNotMatch(arama.out, /2026-12-16-z-eski\.md/);
});

test('dogrula: yerine_gecer hedefi yoksa veya kendini gösterirse uyarır', (t) => {
  const { kok, ev } = miniDepo(t);
  yaz(kok, 'kararlar/2026-12-16-yeni.md', [
    '---', 'tarih: 2026-12-16', 'tur: karar',
    'yerine_gecer: [yok.md, 2026-12-16-yeni.md]', '---',
    '# Yeni', '',
  ].join('\n'));
  const r = calistir(kok, ev, ['dogrula']);
  assert.equal(r.kod, 2, r.out + r.err);
  assert.match(r.out, /yerine_gecer hedefi bulunamadı: yok\.md/);
  assert.match(r.out, /yerine_gecer kendini gösteriyor/);
});
