// Aklımda — kara kutu testler.
// Çalıştır (repo kökünde): npm test  ya da  node --test "testler/**/*.test.mjs"
// Her test geçici bir "mini depo" kurar, oradaki aklimda.mjs kopyasını çalıştırır.
// Gerçek hafıza reposuna, eve veya ağa dokunmaz (URL testi yok).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  copyFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const KOK = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BEYIN = join(KOK, 'araclar', 'aklimda.mjs');
const GIT_VAR = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;

function iki(n) {
  return String(n).padStart(2, '0');
}

/** YYYY-MM-DD, n gün önce (yerel saat). */
function tarihEksi(gun = 0) {
  const d = new Date();
  d.setDate(d.getDate() - gun);
  return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
}

function depoKur(t) {
  const kok = mkdtempSync(join(tmpdir(), 'aklimda-test-'));
  const ev = mkdtempSync(join(tmpdir(), 'aklimda-ev-'));
  t.after(() => {
    for (const p of [kok, ev]) rmSync(p, { recursive: true, force: true });
  });
  for (const d of [
    'araclar',
    'kayitlar/oturumlar',
    'kayitlar/konusmalar',
    'kayitlar/profil',
    'kayitlar/sistem',
    'kararlar',
    'projeler',
    'sablonlar',
    'gelen',
  ]) {
    mkdirSync(join(kok, d), { recursive: true });
  }
  copyFileSync(BEYIN, join(kok, 'araclar', 'aklimda.mjs'));
  copyFileSync(join(KOK, 'package.json'), join(kok, 'package.json'));
  writeFileSync(join(kok, 'sablonlar', 'oturum.md'), '# şablon\n', 'utf8');
  writeFileSync(join(kok, 'beyin.json'), '{"bicim":1}\n', 'utf8');
  return { kok, ev };
}

function calistir(kok, ev, args, ekEnv = {}, cwd = kok) {
  const r = spawnSync(process.execPath, [join(kok, 'araclar', 'aklimda.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env, HOME: ev, USERPROFILE: ev,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'safe.directory',
      GIT_CONFIG_VALUE_0: kok.replaceAll('\\', '/'),
      ...ekEnv,
    },
    timeout: 30000,
  });
  return { kod: r.status ?? -1, out: r.stdout ?? '', err: r.stderr ?? '' };
}

/** Test için mini git deposu kurar (kullanıcı kimliği yerel ayarlanır). */
function gitDeposu(kok) {
  const git = (...args) =>
    spawnSync('git', args, {
      cwd: kok,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'aklimda-test',
        GIT_AUTHOR_EMAIL: 'test@example.invalid',
        GIT_COMMITTER_NAME: 'aklimda-test',
        GIT_COMMITTER_EMAIL: 'test@example.invalid',
      },
    });
  const calistirGit = (...args) => {
    const r = git(...args);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  calistirGit('init', '-q', '-b', 'main');
  calistirGit('config', 'user.name', 'aklimda-test');
  calistirGit('config', 'user.email', 'test@example.invalid');
  return { git, calistirGit };
}

function oturumYaz(kok, secenek = {}) {
  // Varsayılan tarih DÜN: gece yarısı geçse de "son 7 gün" penceresinde kalır.
  const tarih = secenek.tarih ?? tarihEksi(1);
  const saat = secenek.saat ?? '10:00';
  const dosya = secenek.dosya ?? `${tarih}-${saat.replace(':', '')}-test-dsh.md`;
  const alanlar = [
    '---',
    `tarih: ${tarih}`,
    `saat: "${saat}"`,
    'arac: dsh',
    `repolar: [${secenek.repolar ?? 'test'}]`,
    `projeler: [${secenek.projeler ?? ''}]`,
    'tur: oturum',
    `durum: ${secenek.durum ?? 'tamam'}`,
    `sonraki_adim: ${JSON.stringify(secenek.sonraki_adim ?? 'Sonraki adim')}`,
    `kaynaklar: ${secenek.kaynaklar ?? '[]'}`,
    `sonuc: ${JSON.stringify(secenek.sonuc ?? 'Sonuc metni')}`,
    ...(secenek.ekAlanlar ?? []),
    `gizli: ${secenek.gizli ? 'true' : 'false'}`,
    '---',
    '',
  ].join('\n');
  const govde = secenek.govde ?? `# ${secenek.baslik ?? 'Test oturumu'}\n\n## Ne yapıldı\n\n- Ilk madde\n`;
  writeFileSync(join(kok, 'kayitlar', 'oturumlar', dosya), alanlar + govde, 'utf8');
  return dosya;
}

// ---------- frontMatter / oturum okuma ----------

test('frontMatter: satır içi yorum ve tırnak normalizasyonu (recap üzerinden)', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok, { sonuc: 'Satir ici yorum testi', govde: '# Test\n' });
  const yol = join(kok, 'kayitlar', 'oturumlar', readdirSync(join(kok, 'kayitlar', 'oturumlar'))[0]);
  writeFileSync(
    yol,
    readFileSync(yol, 'utf8').replace(
      'sonuc: "Satir ici yorum testi"',
      'sonuc: "Satir ici yorum testi"   # yorum',
    ),
    'utf8',
  );
  const r = calistir(kok, ev, ['recap', '--gun', '7']);
  assert.equal(r.kod, 0, r.err);
  assert.match(r.out, /Satir ici yorum testi/);
  assert.doesNotMatch(r.out, /# yorum/);
});

test('frontMatter: gizli: "true" stringi gizli sayılır', (t) => {
  const { kok, ev } = depoKur(t);
  const dosya = oturumYaz(kok, { sonuc: 'GIZLI-ICERIK-XYZ', baslik: 'Gizli baslik' });
  const yol = join(kok, 'kayitlar', 'oturumlar', dosya);
  writeFileSync(yol, readFileSync(yol, 'utf8').replace('gizli: false', 'gizli: "true"'), 'utf8');
  const r = calistir(kok, ev, ['recap', '--gun', '7']);
  assert.equal(r.kod, 0, r.err);
  assert.doesNotMatch(r.out, /GIZLI-ICERIK-XYZ/);
  assert.match(r.out, /gizli kayıt/i);
});

test('frontMatter: kapanmayan tırnak dogrula hatasıdır', (t) => {
  const { kok, ev } = depoKur(t);
  const dosya = oturumYaz(kok);
  const yol = join(kok, 'kayitlar', 'oturumlar', dosya);
  writeFileSync(yol, readFileSync(yol, 'utf8').replace(/sonuc: ".*"/, 'sonuc: "kapanmamis'), 'utf8');
  const r = calistir(kok, ev, ['dogrula']);
  assert.equal(r.kod, 1, r.out + r.err);
  assert.match(r.out + r.err, /kapanmıyor|kapanmiyor/);
});

test('oturumlar yeniden eskiye sıralanır', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok, { tarih: tarihEksi(3), saat: '09:00', baslik: 'Eski', sonuc: 'ESKI-SONUC' });
  oturumYaz(kok, { tarih: tarihEksi(1), saat: '11:00', baslik: 'Yeni', sonuc: 'YENI-SONUC' });
  const r = calistir(kok, ev, ['recap', '--gun', '7']);
  assert.equal(r.kod, 0, r.err);
  assert.ok(r.out.indexOf('YENI-SONUC') < r.out.indexOf('ESKI-SONUC'), 'yeni kayıt önce gelmeli');
});

test('durum: DURUM.md üretilir ve oturumları listeler', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok, { baslik: 'Durum testi' });
  const r = calistir(kok, ev, ['durum']);
  assert.equal(r.kod, 0, r.err);
  const durum = readFileSync(join(kok, 'DURUM.md'), 'utf8');
  assert.match(durum, /Son üretim:/);
  assert.match(durum, /Durum testi/);
});

test('context: açık işi gösterir ve 2.000 karakteri aşmaz', (t) => {
  const { kok, ev } = depoKur(t);
  for (let i = 0; i < 8; i++) {
    oturumYaz(kok, {
      tarih: tarihEksi(i + 1),
      saat: `0${i + 1}:00`,
      durum: 'devam',
      sonraki_adim: `Bekleyen adim ${i} ${'x'.repeat(150)}`,
    });
  }
  const r = calistir(kok, ev, ['context', '--proje', 'test']);
  assert.equal(r.kod, 0, r.err);
  assert.match(r.out, /Açık işler/);
  assert.match(r.out, /Bekleyen adim/);
  assert.ok(r.out.trim().length <= 2000, `context ${r.out.length} karakter`);
});

test('context: çalışma reposunu seçer ve başka projelerin kayıtlarını göstermez', { skip: !GIT_VAR }, (t) => {
  const { kok, ev } = depoKur(t);
  const checkout = join(ev, 'degisik-checkout-adi');
  const altDizin = join(checkout, 'src');
  mkdirSync(altDizin, { recursive: true });
  const { calistirGit } = gitDeposu(checkout);
  calistirGit('remote', 'add', 'origin', 'https://github.com/ornek/alpha-client.git');
  writeFileSync(join(kok, 'projeler', 'alpha.md'),
    '# Alpha\n\nSon gözden geçirme: 2026-12-16\n\n## Repolar\n\n- `~/GitHub/alpha-client`\n\n## Mevcut durum\n\nProje hazir.\n');

  oturumYaz(kok, { projeler: 'alpha', durum: 'devam', sonraki_adim: 'ALPHA-ACIK-IS', baslik: 'Alpha oturumu' });
  oturumYaz(kok, { repolar: 'alpha-client', saat: '09:00', durum: 'devam', sonraki_adim: 'REPO-ACIK-IS' });
  oturumYaz(kok, { repolar: 'alpha-client', projeler: 'alpha, beta', saat: '11:00', durum: 'devam', sonraki_adim: 'KARMA-ACIK-IS' });
  oturumYaz(kok, { repolar: 'alpha-client', projeler: 'alpha-diger', saat: '12:00', durum: 'devam', sonraki_adim: 'DIGER-ACIK-IS' });
  writeFileSync(join(kok, 'kararlar', '2026-12-15-alpha.md'),
    '---\nprojeler: [alpha]\n---\n# Alpha karari\n');
  writeFileSync(join(kok, 'kararlar', '2026-12-16-diger.md'),
    '---\nprojeler: [alpha-diger]\n---\n# Diger karar\n\nalpha\n');

  const otomatik = calistir(kok, ev, ['context'], {}, altDizin);
  assert.equal(otomatik.kod, 0, otomatik.err);
  assert.match(otomatik.out, /Çalışılan proje: Alpha/);
  assert.match(otomatik.out, /Proje hazir/);
  assert.match(otomatik.out, /ALPHA-ACIK-IS/);
  assert.match(otomatik.out, /REPO-ACIK-IS/);
  assert.match(otomatik.out, /Alpha karari/);
  assert.match(otomatik.out, /Alpha oturumu/);
  assert.doesNotMatch(otomatik.out, /KARMA-ACIK-IS|DIGER-ACIK-IS|Diger karar/);

  const secili = calistir(kok, ev, ['context', '--proje', 'alpha-diger'], {}, altDizin);
  assert.equal(secili.kod, 0, secili.err);
  assert.match(secili.out, /DIGER-ACIK-IS/);
  assert.doesNotMatch(secili.out, /REPO-ACIK-IS|Alpha karari/);
  const bagla = calistir(kok, ev, ['bagla', 'alpha-diger'], {}, altDizin);
  assert.equal(bagla.kod, 0, bagla.err);
  const bagli = calistir(kok, ev, ['context'], {}, altDizin);
  assert.match(bagli.out, /DIGER-ACIK-IS/);
  assert.doesNotMatch(bagli.out, /ALPHA-ACIK-IS|Alpha karari/);

  const bilinmeyen = calistir(kok, ev, ['context'], {}, ev);
  assert.equal(bilinmeyen.kod, 0, bilinmeyen.err);
  assert.match(bilinmeyen.out, /kayıtlı proje durumu bulunamadı/);
  assert.doesNotMatch(bilinmeyen.out, /Alpha|ACIK-IS/);
  assert.equal(calistir(kok, ev, ['context', '--proje'], {}, altDizin).kod, 2);
});

// ---------- dogrula ----------

test('dogrula: temiz mini depoda 0 hata / 0 uyarı', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok);
  const r = calistir(kok, ev, ['dogrula']);
  assert.equal(r.kod, 0, r.out + r.err);
  assert.match(r.out, /hata yok/);
  assert.match(r.out, /uyarı yok/);
});

test('eski tamamlandi oturum durumu tamam olarak okunur ve doğrulanır', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok, { durum: 'tamamlandi' });
  const denetim = calistir(kok, ev, ['dogrula']);
  assert.equal(denetim.kod, 0, denetim.out + denetim.err);
  const durum = calistir(kok, ev, ['durum']);
  assert.equal(durum.kod, 0, durum.out + durum.err);
  assert.match(durum.out, /\| tamam \|/);
  assert.doesNotMatch(durum.out, /tamamlandi/);
});

test('dogrula: sır desenini hata olarak yakalar', (t) => {
  const { kok, ev } = depoKur(t);
  writeFileSync(join(kok, 'kayitlar', 'sistem', 'not.md'), '# not\n\npassword = "supersecret123"\n', 'utf8');
  const r = calistir(kok, ev, ['dogrula']);
  assert.equal(r.kod, 1, r.out + r.err);
  assert.match(r.out, /olası sır/);
});

// ---------- not-oku / not-duzenle ----------

test('not-duzenle: sha uyuşmazlığında exit 2 ve dosya değişmez', (t) => {
  const { kok, ev } = depoKur(t);
  const yol = join(kok, 'projeler', 'kart.md');
  writeFileSync(yol, '# Kart\n\nEski satir\n', 'utf8');
  const hash = JSON.parse(calistir(kok, ev, ['not-oku', 'projeler/kart.md']).out).sha256;
  writeFileSync(yol, '# Kart\n\nDeğişti\n', 'utf8');
  writeFileSync(join(kok, 'edits.json'), JSON.stringify([{ eski: 'Değişti', yeni: 'Yeni' }]), 'utf8');
  const r = calistir(kok, ev, ['not-duzenle', 'projeler/kart.md', '--sha256', hash, '--edits', 'edits.json']);
  assert.equal(r.kod, 2, r.out + r.err);
  assert.match(readFileSync(yol, 'utf8'), /Değişti/);
});

test('not-duzenle: doğru sha ile atomik yazar ve yedek bırakır', (t) => {
  const { kok, ev } = depoKur(t);
  const yol = join(kok, 'projeler', 'kart.md');
  writeFileSync(yol, '# Kart\n\nEski satir\n', 'utf8');
  const hash = JSON.parse(calistir(kok, ev, ['not-oku', 'projeler/kart.md']).out).sha256;
  writeFileSync(join(kok, 'edits.json'), JSON.stringify([{ eski: 'Eski satir', yeni: 'Yeni satir' }]), 'utf8');
  const r = calistir(kok, ev, ['not-duzenle', 'projeler/kart.md', '--sha256', hash, '--edits', 'edits.json']);
  assert.equal(r.kod, 0, r.out + r.err);
  assert.match(readFileSync(yol, 'utf8'), /Yeni satir/);
  assert.equal(readdirSync(join(kok, '.calisma', 'yedek')).length, 1);
});

// ---------- ara ----------

test('ara: Türkçe ek soyma ve determinizm', (t) => {
  const { kok, ev } = depoKur(t);
  writeFileSync(join(kok, 'kayitlar', 'sistem', 'a.md'), '# A\n\nkitapları okuduk\n', 'utf8');
  writeFileSync(join(kok, 'kayitlar', 'sistem', 'b.md'), '# B\n\nbaska konu\n', 'utf8');
  const r1 = calistir(kok, ev, ['ara', 'kitap', '--limit', '5']);
  const r2 = calistir(kok, ev, ['ara', 'kitap', '--limit', '5']);
  assert.equal(r1.kod, 0, r1.err);
  assert.match(r1.out, /kayitlar\/sistem\/a\.md/);
  assert.doesNotMatch(r1.out, /kayitlar\/sistem\/b\.md/);
  assert.equal(r1.out, r2.out, 'ara deterministik olmalı');
});

test('ara ve bul: Node hazır indeksi okur; yenilemeyi Blood yapar ve gerektiğinde Node devralır', (t) => {
  const { kok, ev } = depoKur(t);
  const not = 'kayitlar/sistem/node.md';
  writeFileSync(join(kok, not), '---\ntur: karar\nprojeler: [alpha]\n---\n# Kitap\n\nkitap node\n');
  const aday = join(kok, 'index.js');
  const indeks = join(kok, '.calisma', 'indeks.json');
  const isaret = join(kok, '.calisma', 'blood-cagrildi');
  const argumanlar = ['kitap', '--proje', 'alpha', '--tur', 'karar', '--limit', '1'];
  const yenile = [...argumanlar, '--yenile'];
  const hazir = { AKLIMDA_BLOOD_ARA: process.execPath };
  writeFileSync(aday, `
    import assert from 'node:assert/strict';
    import { createHash } from 'node:crypto';
    import { readFileSync, statSync, writeFileSync } from 'node:fs';
    import { basename, dirname, join } from 'node:path';
    const hedef = process.argv[2];
    const calisma = dirname(hedef);
    writeFileSync(join(calisma, 'blood-cagrildi'), 'çağrıldı');
    assert.match(basename(hedef), /^indeks\\.aklimda-tmp-/);
    assert.deepEqual(process.argv.slice(3), [
      'kitap', '--limit', '1', '--refresh', '--proje', 'alpha', '--tur', 'karar',
    ]);
    const kok = dirname(calisma);
    const belgeler = Object.fromEntries(['${not}', 'sablonlar/oturum.md'].map((yol) => {
      const dosya = join(kok, yol);
      const st = statSync(dosya, { bigint: true });
      const metin = readFileSync(dosya, 'utf8');
      const not = yol === '${not}';
      return [yol, {
        mtimeNs: st.mtimeNs.toString(), boyut: Number(st.size),
        sha256: createHash('sha256').update(metin).digest('hex'),
        uzunluk: 1, terimler: not ? { kitap: 1, kitab: 1 } : {},
        tur: not ? 'karar' : '', projeler: not ? ['alpha'] : [], repolar: [],
      }];
    }));
    writeFileSync(hedef, JSON.stringify({ surum: 4, guncelleme: '2027-01-01T00:00:00Z', belgeler }));
    console.log(JSON.stringify({
      protocol: 2, documents: 2, eligible: 1, matches: 1,
      hits: [{ path: '${not}', score: 1.5, matched: ['kitap'], snippet: 'Blood alıntısı' }],
    }));
  `);

  const node = calistir(kok, ev, ['ara', ...argumanlar], hazir);
  assert.equal(node.kod, 0, node.err);
  assert.match(node.out, /kayitlar\/sistem\/node\.md/);
  assert.ok(!existsSync(isaret));

  const blood = calistir(kok, ev, ['bul', ...yenile], hazir);
  assert.equal(blood.kod, 0, blood.err);
  assert.match(blood.out, /eşleşen: kitap · Blood alıntısı/);
  assert.ok(existsSync(isaret));
  const aktarilan = readFileSync(indeks, 'utf8');
  assert.equal(typeof JSON.parse(aktarilan).belgeler[not].mtimeNs, 'string');
  rmSync(isaret);
  const sonraki = calistir(kok, ev, ['ara', ...argumanlar], hazir);
  assert.equal(sonraki.kod, 0, sonraki.err);
  assert.doesNotMatch(sonraki.out, /Blood alıntısı/);
  assert.equal(readFileSync(indeks, 'utf8'), aktarilan);
  assert.ok(!existsSync(isaret));

  const kapali = calistir(kok, ev, ['ara', ...yenile], { AKLIMDA_BLOOD_ARA: '0' });
  assert.equal(kapali.kod, 0, kapali.err);
  assert.equal(kapali.out, node.out);

  const eksik = calistir(kok, ev, ['ara', ...yenile], { AKLIMDA_BLOOD_ARA: join(kok, 'bulunamadi') });
  assert.equal(eksik.kod, 0, eksik.err);
  assert.equal(eksik.out, node.out);

  writeFileSync(aday, 'process.exit(9);');
  const hatali = calistir(kok, ev, ['ara', ...yenile], hazir);
  assert.equal(hatali.kod, 0, hatali.err);
  assert.equal(hatali.out, node.out);

  writeFileSync(aday, 'console.log(JSON.stringify({ protocol: 2, documents: 0, eligible: 0, matches: 0, hits: [] }));');
  const indekssiz = calistir(kok, ev, ['ara', ...yenile], hazir);
  assert.equal(indekssiz.kod, 0, indekssiz.err);
  assert.equal(indekssiz.out, node.out);
});

test('ara: --proje filtresi hem daraltır hem eşleşeni bulur; geçersiz --limit exit 2', (t) => {
  const { kok, ev } = depoKur(t);
  writeFileSync(
    join(kok, 'kayitlar', 'sistem', 'p.md'),
    '---\ntarih: 2026-11-01\ntur: karar\nprojeler: [alpha]\nrepolar: [alpha]\n---\n# Alpha\n\ntest kelimesi\n',
    'utf8',
  );
  writeFileSync(
    join(kok, 'kayitlar', 'sistem', 'q.md'),
    '---\ntarih: 2026-11-01\ntur: karar\nprojeler: [beta]\nrepolar: [beta]\n---\n# Beta\n\ntest kelimesi\n',
    'utf8',
  );
  const dar = calistir(kok, ev, ['ara', 'kelime', '--proje', 'alpha', '--limit', '5']);
  assert.equal(dar.kod, 0, dar.err);
  assert.match(dar.out, /sistem\/p\.md/);
  assert.doesNotMatch(dar.out, /sistem\/q\.md/);
  const h = calistir(kok, ev, ['ara', 'kelime', '--limit', '0']);
  assert.equal(h.kod, 2);
});

test('ara ve bul: proje kodu ve kart başlığı eşleşir, karma ve komşu projeler dışarıda kalır', (t) => {
  const { kok, ev } = depoKur(t);
  const notlar = {
    'projeler/api.md': 'tur: proje\n---\n# API Platformu',
    'projeler/api-v2.md': 'tur: proje\n---\n# API Platformu V2',
    'projeler/aaa.md': 'tur: proje\n---\n# api',
    'kayitlar/sistem/proje.md': 'tur: bilgi\nprojeler: [api]\nrepolar: [baska]\n---\n# Proje',
    'kayitlar/sistem/rumuz.md': 'tur: bilgi\nprojeler: [api, API Platformu]\n---\n# Rumuz',
    'kayitlar/sistem/repo.md': 'repolar: [API]\n---\n# Repo',
    'kayitlar/sistem/komsu.md': 'projeler: [api-v2]\nrepolar: [api]\n---\n# Komşu',
    'kayitlar/sistem/ortak.md': 'projeler: [api, api-v2]\n---\n# Ortak',
    'kayitlar/sistem/api-yol.md': 'tur: bilgi\n---\n# Yalnız dosya adı',
  };
  for (const [yol, metin] of Object.entries(notlar)) {
    writeFileSync(join(kok, yol), `---\n${metin}\n\nManyetik pusula.\n`, 'utf8');
  }

  for (const [komut, proje] of [['ara', 'API'], ['bul', 'API Platformu']]) {
    const r = calistir(kok, ev, [komut, 'pusula', '--proje', proje]);
    assert.equal(r.kod, 0, r.out + r.err);
    const bulunan = [...r.out.matchAll(/^\d+\. \S+  (.+)$/gm)].map((m) => m[1]).sort();
    assert.deepEqual(bulunan, [
      'kayitlar/sistem/proje.md', 'kayitlar/sistem/repo.md', 'kayitlar/sistem/rumuz.md', 'projeler/api.md',
    ]);
  }
  const tur = calistir(kok, ev, ['ara', 'pusula', '--proje', 'api', '--tur', 'bilgi']);
  assert.equal(tur.kod, 0, tur.out + tur.err);
  assert.match(tur.out, /2 filtreye uygun · 2 eşleşme/);

  const eksik = calistir(kok, ev, ['ara', 'pusula', '--proje=']);
  assert.equal(eksik.kod, 2, eksik.out + eksik.err);
  assert.match(eksik.err, /--proje için proje adı gerekli/);
});

// ---------- recap ----------

test('recap: --gun penceresi ve eski kayıtta "Ne yapıldı" fallback', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok, { tarih: tarihEksi(40), saat: '08:00', baslik: 'Eski kayit', sonuc: 'ESKI-SONUC' });
  // sonuc boş: "Ne yapıldı" ilk maddesi fallback olmalı
  oturumYaz(kok, { tarih: tarihEksi(1), saat: '09:30', baslik: 'Fallback', sonuc: '' });
  const dar = calistir(kok, ev, ['recap', '--gun', '7']);
  assert.equal(dar.kod, 0, dar.err);
  assert.doesNotMatch(dar.out, /ESKI-SONUC/);
  const genis = calistir(kok, ev, ['recap', '--gun', '400']);
  assert.match(genis.out, /ESKI-SONUC/);
  assert.match(genis.out, /Ilk madde/);
});

// ---------- arsivle ----------

test('arsivle: kuru çalıştırma hiçbir dosya taşımaz, planı gösterir', (t) => {
  const { kok, ev } = depoKur(t);
  const dosya = oturumYaz(kok, { tarih: tarihEksi(60), saat: '08:00' });
  const r = calistir(kok, ev, ['arsivle', '--gun', '30']);
  assert.equal(r.kod, 0, r.err);
  assert.match(r.out, new RegExp(dosya.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.ok(existsSync(join(kok, 'kayitlar', 'oturumlar', dosya)), 'kuru çalıştırma taşımamalı');
  assert.ok(!existsSync(join(kok, 'kayitlar', 'arsiv')), 'arşiv dizini oluşmamalı');
});

test('arsivle --uygula: taşır, göreli linki yeniden yazar, recap arşivi bulur', (t) => {
  const { kok, ev } = depoKur(t);
  writeFileSync(join(kok, 'kararlar', 'k.md'), '# Karar\n', 'utf8');
  const dosya = oturumYaz(kok, {
    tarih: tarihEksi(60),
    saat: '08:00',
    govde: '# Eski\n\n[karar](../../kararlar/k.md)\n',
  });
  const r = calistir(kok, ev, ['arsivle', '--gun', '30', '--uygula']);
  assert.equal(r.kod, 0, r.out + r.err);
  const arsiv = join(kok, 'kayitlar', 'arsiv', tarihEksi(60).slice(0, 7), dosya);
  assert.ok(existsSync(arsiv), 'arşive taşınmalı');
  assert.ok(!existsSync(join(kok, 'kayitlar', 'oturumlar', dosya)), 'aktif dizinden çıkmalı');
  assert.match(readFileSync(arsiv, 'utf8'), /\.\.\/\.\.\/\.\.\/kararlar\/k\.md/);
  const d = calistir(kok, ev, ['dogrula']);
  assert.doesNotMatch(d.out, /kırık bağlantı/);
  const rec = calistir(kok, ev, ['recap', '--gun', '400']);
  assert.match(rec.out, /Sonuc metni/);
});

// ---------- yakala ----------

test('yakala: metin kartı oluşturur, --islenmis kart olmayanı reddeder', (t) => {
  const { kok, ev } = depoKur(t);
  writeFileSync(join(kok, 'gelen', 'README.md'), '# gelen\n', 'utf8');
  const r = calistir(kok, ev, ['yakala', 'bellek testi metni', '--baslik', 'Test yakalama']);
  assert.equal(r.kod, 0, r.err);
  const kartlar = readdirSync(join(kok, 'gelen')).filter((f) => f.endsWith('.md') && f !== 'README.md');
  assert.equal(kartlar.length, 1, kartlar.join(','));
  const kart = readFileSync(join(kok, 'gelen', kartlar[0]), 'utf8');
  assert.match(kart, /# YAKALAMA: Test yakalama/);
  assert.match(kart, /bellek testi metni/);

  const m = calistir(kok, ev, ['yakala', '--islenmis', `gelen/${kartlar[0]}`]);
  assert.equal(m.kod, 0, m.out + m.err);
  assert.ok(existsSync(join(kok, 'gelen', 'islenmis', kartlar[0])));

  const red = calistir(kok, ev, ['yakala', '--islenmis', 'gelen/README.md']);
  assert.equal(red.kod, 2, 'README yakalama kartı değildir');
});

test('yakala: yol gibi görünen olmayan dosya ve desteklenmeyen şema exit 2', (t) => {
  const { kok, ev } = depoKur(t);
  const r = calistir(kok, ev, ['yakala', 'notlar.md']);
  assert.equal(r.kod, 2, r.out + r.err);
  const s = calistir(kok, ev, ['yakala', 'file:///etc/passwd']);
  assert.equal(s.kod, 2);
});

// ---------- kapatir (açık adım kapatma) ----------

test('kapatir: kapatılan adım context/DURUM/kontrol değil, recap geçmişinde görünür', (t) => {
  const { kok, ev } = depoKur(t);
  const eski = oturumYaz(kok, {
    tarih: tarihEksi(20),
    saat: '08:00',
    durum: 'devam',
    baslik: 'Eski acik is',
    sonraki_adim: 'ESKI-ACIK-ADIM-TAMAMLA',
  });
  const once = calistir(kok, ev, ['context', '--proje', 'test']);
  assert.match(once.out, /ESKI-ACIK-ADIM-TAMAMLA/);
  const durum1 = calistir(kok, ev, ['durum']);
  assert.equal(durum1.kod, 0, durum1.err);
  assert.match(readFileSync(join(kok, 'DURUM.md'), 'utf8'), /ESKI-ACIK-ADIM-TAMAMLA/);

  oturumYaz(kok, {
    tarih: tarihEksi(1),
    saat: '09:00',
    baslik: 'Bakim kapanisi',
    sonuc: 'Eski adım tamamlandı',
    ekAlanlar: [`kapatir: [${eski}]`],
  });
  const sonra = calistir(kok, ev, ['context', '--proje', 'test']);
  assert.equal(sonra.kod, 0, sonra.err);
  assert.doesNotMatch(sonra.out, /ESKI-ACIK-ADIM-TAMAMLA/);
  const durum2 = calistir(kok, ev, ['durum']);
  assert.equal(durum2.kod, 0, durum2.err);
  assert.doesNotMatch(readFileSync(join(kok, 'DURUM.md'), 'utf8'), /ESKI-ACIK-ADIM-TAMAMLA/);
  const k = calistir(kok, ev, ['kontrol']);
  assert.doesNotMatch(k.out, /ESKI-ACIK-ADIM-TAMAMLA/);
  const rec = calistir(kok, ev, ['recap', '--gun', '400']);
  assert.match(rec.out, /ESKI-ACIK-ADIM-TAMAMLA/, 'geçmiş recap korunmalı');
});

test('dogrula: geçersiz kapatir hedefini uyarı olarak yakalar', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok, { ekAlanlar: ['kapatir: [2026-01-01-0000-yok-dsh.md]'] });
  const r = calistir(kok, ev, ['dogrula']);
  assert.equal(r.kod, 2, r.out + r.err);
  assert.match(r.out, /kapatir hedefi bulunamadı/);
});

// ---------- kaydet --kuru ----------

test('kaydet --kuru: Git deposu, DURUM veya kilit oluşturmadan planı gösterir', (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok, { kaynaklar: ['DURUM.md'] });
  writeFileSync(join(kok, 'README.md'), '[Durum](DURUM.md)\n', 'utf8');
  const r = calistir(kok, ev, ['kaydet', '--kuru']);
  assert.equal(r.kod, 0, r.out + r.err);
  assert.match(r.out, /DURUM.md yenilenecek/);
  assert.match(r.out, /Commit edilecek 1 dosya:\s+"DURUM.md"/);
  assert.doesNotMatch(r.out, /kaynak yok|kırık bağlantı/);
  for (const yol of ['DURUM.md', '.git', '.calisma']) {
    assert.ok(!existsSync(join(kok, yol)), `${yol} oluşturulmamalı`);
  }
});

test('kaydet --kuru: canlı kilidi korur ve hazırlanacak DURUM içeriğini denetler', (t) => {
  const { kok, ev } = depoKur(t);
  const kilit = join(kok, '.calisma', 'kilit');
  mkdirSync(dirname(kilit));
  const sahip = JSON.stringify({ pid: process.pid, komut: 'kaydet' });
  writeFileSync(kilit, sahip, 'utf8');

  const ek = join(kok, 'kayitlar', 'sistem', 'durum-ek.md');
  writeFileSync(ek, '[Örnek](bulunmayan.md)\n', 'utf8');
  const r = calistir(kok, ev, ['kaydet', '--kuru'], { AKLIMDA_KILIT_BEKLE_MS: '0' });
  assert.equal(r.kod, 0, r.out + r.err);
  assert.match(r.out, /DURUM.md: kırık bağlantı/);
  assert.equal(readFileSync(kilit, 'utf8'), sahip);
  assert.ok(!existsSync(join(kok, 'DURUM.md')));

  writeFileSync(ek, 'password = "synthetic-test-only"\n', 'utf8');
  const hata = calistir(kok, ev, ['kaydet', '--kuru'], { AKLIMDA_KILIT_BEKLE_MS: '0' });
  assert.equal(hata.kod, 1, hata.out + hata.err);
  assert.match(hata.err, /DURUM.md: olası sır/);
  assert.equal(readFileSync(kilit, 'utf8'), sahip);
  assert.ok(!existsSync(join(kok, 'DURUM.md')));
});

test('kaydet --kuru: çalışma kopyası, HEAD ve Git indexi değişmez', { skip: !GIT_VAR }, (t) => {
  const { kok, ev } = depoKur(t);
  oturumYaz(kok);
  writeFileSync(join(kok, 'README.md'), '# readme\n', 'utf8');
  const { calistirGit } = gitDeposu(kok);
  calistirGit('add', '-A');
  calistirGit('commit', '-q', '-m', 'ilk');
  const head = calistirGit('rev-parse', 'HEAD');
  const sayi = calistirGit('rev-list', '--count', 'HEAD');
  writeFileSync(join(kok, 'README.md'), '# readme degisti\n', 'utf8');
  calistirGit('add', 'README.md');
  const durumYolu = join(kok, 'DURUM.md');
  const durum = '# Elle kalmış eski özet\n\n[Eski bağlantı](bulunmayan.md)\n';
  writeFileSync(durumYolu, durum, 'utf8');
  calistirGit('add', 'DURUM.md');
  const oncekiIndex = readFileSync(join(kok, '.git', 'index'));

  const r = calistir(kok, ev, ['kaydet', '--kuru']);
  assert.equal(r.kod, 0, r.out + r.err);
  assert.match(r.out, /DURUM.md yenilenecek/);
  assert.doesNotMatch(r.out, /DURUM.md: kırık bağlantı/);
  assert.equal(readFileSync(durumYolu, 'utf8'), durum);
  assert.equal(calistirGit('rev-parse', 'HEAD'), head, 'HEAD değişmemeli');
  assert.equal(calistirGit('rev-list', '--count', 'HEAD'), sayi, 'commit sayısı değişmemeli');
  assert.deepEqual(readFileSync(join(kok, '.git', 'index')), oncekiIndex, 'index değişmemeli');
  assert.match(calistirGit('status', '--porcelain'), /^M  README\.md$/m, 'staged değişiklik korunmalı');

  calistirGit('commit', '-q', '-m', 'mevcut özet');
  calistirGit('rm', 'DURUM.md');
  const silinmisIndex = readFileSync(join(kok, '.git', 'index'));
  const silinmis = calistir(kok, ev, ['kaydet', '--kuru']);
  assert.equal(silinmis.kod, 0, silinmis.out + silinmis.err);
  assert.match(silinmis.out, /Commit edilecek 1 dosya:\s+"DURUM.md"/);
  assert.ok(!existsSync(durumYolu));
  assert.deepEqual(readFileSync(join(kok, '.git', 'index')), silinmisIndex);
  assert.ok(!existsSync(join(kok, '.calisma')));
});

test('kaydet: hafıza yollarını commit eder ve kapsam dışındaki Git indexini korur', { skip: !GIT_VAR }, (t) => {
  const { kok, ev } = depoKur(t);
  const { calistirGit } = gitDeposu(kok);
  oturumYaz(kok);
  writeFileSync(join(kok, 'indirilen.txt'), 'kapsam dışı');
  calistirGit('add', '--', 'indirilen.txt');
  const plan = calistir(kok, ev, ['kaydet', '--kuru']);
  assert.equal(plan.kod, 0, plan.err);
  assert.match(plan.out, /kapsamı dışında.*dosya/);
  const r = calistir(kok, ev, ['kaydet']);
  assert.equal(r.kod, 0, r.err);
  assert.match(calistirGit('ls-tree', '-r', '--name-only', 'HEAD'), /kayitlar\/oturumlar\//);
  assert.equal(calistirGit('diff', '--cached', '--name-only'), 'indirilen.txt');
});

test('kaydet --kuru: çakışmada exit 4 ve DURUM.md yazılmaz', { skip: !GIT_VAR }, (t) => {
  const { kok, ev } = depoKur(t);
  writeFileSync(join(kok, 'DURUM.md'), '# DURUM v1\n', 'utf8');
  const { calistirGit } = gitDeposu(kok);
  calistirGit('add', '-A');
  calistirGit('commit', '-q', '-m', 'ilk');
  calistirGit('checkout', '-q', '-b', 'dal');
  writeFileSync(join(kok, 'DURUM.md'), '# DURUM dal\n', 'utf8');
  calistirGit('commit', '-q', '-am', 'dal');
  calistirGit('checkout', '-q', 'main');
  writeFileSync(join(kok, 'DURUM.md'), '# DURUM main\n', 'utf8');
  calistirGit('commit', '-q', '-am', 'main');
  const birles = spawnSync('git', ['merge', 'dal'], { cwd: kok, encoding: 'utf8' });
  assert.notEqual(birles.status, 0, 'çakışma bekleniyordu');
  const once = readFileSync(join(kok, 'DURUM.md'), 'utf8');

  const r = calistir(kok, ev, ['kaydet', '--kuru']);
  assert.equal(r.kod, 4, r.out + r.err);
  assert.match(r.out + r.err, /Çakışma/);
  assert.equal(readFileSync(join(kok, 'DURUM.md'), 'utf8'), once, 'DURUM.md çalışma kopyası ezilmemeli');
});

test('kaydet: Obsidian bağlantılarını önizler, kaydeder ve alanlar değişince günceller', { skip: !GIT_VAR }, (t) => {
  const { kok, ev } = depoKur(t);
  const { calistirGit } = gitDeposu(kok);
  const kararYolu = 'kararlar/yeni.md';
  const kartYolu = 'projeler/atolye.md';
  const karar = [
    '---', 'tarih: 2025-01-02', 'tur: karar', 'projeler: [atolye]',
    'kaynaklar: [projeler/atolye.md, projeler/atolye.md, projeler/eksik.md, kararlar/yeni.md]',
    'yerine_gecer: eski.md', '---', '# Yeni karar', '', 'Elle eklenen [[ayri]].', '',
  ].join('\r\n');
  const kart = '---\ntur: proje\nkaynaklar: [kararlar/eski.md]\n---\n# Atölye\n\n## Notes\nKısa not.\n';
  writeFileSync(join(kok, kararYolu), karar);
  writeFileSync(join(kok, kartYolu), kart);
  writeFileSync(join(kok, 'kararlar/eski.md'), '---\ntarih: 2025-01-01\n---\n# Eski karar\n');
  writeFileSync(join(kok, 'projeler/ayri.md'), '# Ayrı\n');
  calistirGit('add', '.');
  calistirGit('commit', '-qm', 'bağlantılardan önce');

  const context = () => calistir(kok, ev, ['context', '--proje', 'atolye']).out;
  const oncekiBaglam = context();
  assert.match(oncekiBaglam, /Kısa not\./);
  assert.match(oncekiBaglam, /Yeni karar/);

  const plan = calistir(kok, ev, ['kaydet', '--kuru']);
  assert.equal(plan.kod, 0, plan.out + plan.err);
  assert.match(plan.out, /2 notun Obsidian bağlantıları güncellenecek/);
  assert.match(plan.out, /"kararlar\/yeni.md"/);
  assert.equal(readFileSync(join(kok, kararYolu), 'utf8'), karar);

  const ilk = calistir(kok, ev, ['kaydet']);
  assert.equal(ilk.kod, 0, ilk.out + ilk.err);
  const guncel = readFileSync(join(kok, kararYolu), 'utf8');
  assert.ok(guncel.startsWith(karar));
  assert.equal(guncel.match(/\[\[projeler\/atolye\.md\]\]/g)?.length, 1);
  assert.match(guncel, /\[\[kararlar\/eski\.md\]\]/);
  assert.doesNotMatch(guncel, /\[\[(?:projeler\/eksik|kararlar\/yeni)\.md\]\]/);
  assert.match(calistirGit('show', `HEAD:${kararYolu}`), /\[\[projeler\/atolye\.md\]\]/);
  assert.equal(context(), oncekiBaglam);
  assert.ok(oncekiBaglam.trimEnd().length <= 2000);

  const head = calistirGit('rev-parse', 'HEAD');
  const tekrar = calistir(kok, ev, ['kaydet']);
  assert.equal(tekrar.kod, 0, tekrar.out + tekrar.err);
  assert.equal(calistirGit('rev-parse', 'HEAD'), head);

  const temizKarar = karar.replace(/^kaynaklar: .*$/m, 'kaynaklar: []')
    .replace('yerine_gecer: eski.md', 'yerine_gecer: []');
  writeFileSync(join(kok, kararYolu), guncel.replace(karar, temizKarar));
  const temizle = calistir(kok, ev, ['kaydet']);
  assert.equal(temizle.kod, 0, temizle.out + temizle.err);
  assert.equal(readFileSync(join(kok, kararYolu), 'utf8'), temizKarar);
});

test('kaydet: ağsız kaydeder, aynı özeti ve HEAD’i tekrar yazmaz', { skip: !GIT_VAR }, (t) => {
  const { kok, ev } = depoKur(t);
  const { calistirGit } = gitDeposu(kok);
  calistirGit('remote', 'add', 'origin', join(ev, 'olmayan-uzak.git'));
  writeFileSync(join(kok, '.gitignore'), '.calisma/\n', 'utf8');
  oturumYaz(kok);
  const ilk = calistir(kok, ev, ['kaydet']);
  assert.equal(ilk.kod, 0, ilk.out + ilk.err);
  const dosya = join(kok, 'DURUM.md');
  const ozet = readFileSync(dosya, 'utf8').replace(/Son üretim: \d{4}-\d{2}-\d{2} \d{2}:\d{2}/, 'Son üretim: 2000-01-01 00:00');
  writeFileSync(dosya, ozet, 'utf8');
  calistirGit('add', 'DURUM.md');
  calistirGit('commit', '-m', 'Üretim saati denemesi');
  const head = calistirGit('rev-parse', 'HEAD');
  const tekrar = calistir(kok, ev, ['kaydet']);
  assert.equal(tekrar.kod, 0, tekrar.out + tekrar.err);
  assert.equal(readFileSync(dosya, 'utf8'), ozet);
  assert.equal(calistirGit('rev-parse', 'HEAD'), head);
  assert.equal(calistirGit('status', '--porcelain'), '');
});

test('kur: seçilen dilde talimat üretir ve kullanıcı ayarlarına yazmaz', (t) => {
  const { kok, ev } = depoKur(t);
  const tr = calistir(kok, ev, ['kur']);
  const en = calistir(kok, ev, ['kur', '--en']);
  assert.equal(tr.kod, 0, tr.err);
  assert.equal(en.kod, 0, en.err);
  assert.match(tr.out, /Kişisel hafıza/);
  assert.match(en.out, /Personal memory/);
  assert.ok(tr.out.includes(BEYIN.replace(KOK, kok).replaceAll('\\', '/')));
  assert.match(en.out, /BEYIN\.en\.md/);
  assert.deepEqual(readdirSync(ev), []);
});

test('surum: package.json sürümünü yazar; yoksa exit 2', (t) => {
  const { kok, ev } = depoKur(t);
  const r = calistir(kok, ev, ['surum']);
  assert.equal(r.kod, 0, r.err);
  assert.match(r.out, /^Aklımda \d+\.\d+\.\d+/m);
  rmSync(join(kok, 'package.json'));
  const yok = calistir(kok, ev, ['surum']);
  assert.equal(yok.kod, 2, yok.out + yok.err);
  assert.match(yok.err, /Sürüm okunamadı/);
});
