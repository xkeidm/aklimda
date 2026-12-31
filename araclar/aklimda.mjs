#!/usr/bin/env node
// Aklımda — ikinci beyin CLI'ı. Bağımlılıksız Node 22.
// Kullanım: node araclar/aklimda.mjs --hafiza <dizin> <komut> [--bayrak]

import {
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  lstatSync,
  statSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  copyFileSync,
  appendFileSync,
  realpathSync,
} from 'node:fs';
import { join, dirname, resolve, relative, basename, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';

const MOTOR = fileURLToPath(import.meta.url);
const KAYNAK = resolve(dirname(MOTOR), '..');
const argv = process.argv.slice(2);
const seciliHafiza = argv[0] === '--hafiza';
const hafiza = seciliHafiza ? argv.splice(0, 2)[1] : '';
if (seciliHafiza && (!hafiza || hafiza.startsWith('--'))) {
  console.error('Usage / Kullanım: node araclar/aklimda.mjs --hafiza <directory> <command>');
  process.exit(2);
}
const KOK = hafiza ? resolve(hafiza) : KAYNAK;
const KOMUT = argv[0] === '--help' ? undefined : argv[0];
const BAYRAKLAR = new Set(argv.filter((a) => a.startsWith('--')));
const SERBEST = argv.slice(1).filter((a) => !a.startsWith('--')).join(' ').trim();

const bilinenHafiza = existsSync(join(KOK, 'beyin.json')) || (seciliHafiza &&
  existsSync(join(KOK, 'BEYIN.md')) && existsSync(join(KOK, 'kayitlar')));
if (KOMUT && !['surum', 'sürüm'].includes(KOMUT) && !bilinenHafiza) {
  console.error('✖ Select an initialized memory folder with --hafiza. / --hafiza ile bir hafıza dizini seç.');
  process.exit(2);
}

const ATLA = new Set(['.git', 'node_modules', '.obsidian', 'gelen', '.calisma']);

// Boyut bütçesi (Faz 4.2): DURUM.md ≤8 KB; context kendi içinde ≤2.000 karaktere kırpılır.
const DURUM_BUTCE_BAYT = 8 * 1024;
const NOT_BAGLANTI_BLOGU = /\r?\n\r?\n<!-- aklimda:baglantilar -->\r?\n(?:- (?:Kaynak|Yerine geçtiği karar): \[\[[^\r\n]+\]\]\r?\n)+<!-- \/aklimda:baglantilar -->(?:\r?\n|$)/;

// Ham yakalama kutusu Git dışında kalır.
const GELEN_DIZIN = join(KOK, 'gelen');
const GELEN_ISLENMIS = join(GELEN_DIZIN, 'islenmis');
const YAKALA_HAM_SINIR = 200 * 1024; // bayt

// ---------- yardımcılar ----------

function bugun() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function simdi() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${bugun()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function oku(yol) {
  return readFileSync(yol, 'utf8');
}

function yaz(yol, icerik) {
  mkdirSync(dirname(yol), { recursive: true });
  writeFileSync(yol, icerik, 'utf8');
}

function mdDosyalar(dizin, birikim = []) {
  if (!existsSync(dizin)) return birikim;
  for (const girdi of readdirSync(dizin, { withFileTypes: true })) {
    const yol = join(dizin, girdi.name);
    if (girdi.isDirectory() && !ATLA.has(girdi.name)) mdDosyalar(yol, birikim);
    else if (girdi.isFile() && girdi.name.endsWith('.md')) birikim.push(yol);
  }
  return birikim;
}

function gorece(yol) {
  return relative(KOK, yol).replaceAll('\\', '/');
}

/** Basit YAML front matter ayrıştırıcı (düz anahtar/değer + [dizi] + blok liste + tırnak). */
function frontMatter(metin) {
  const satirlar = metin.split(/\r?\n/);
  if (satirlar[0]?.trim() !== '---') return { veri: {}, govde: metin, var: false };
  let bitis = -1;
  for (let i = 1; i < satirlar.length; i++) {
    if (satirlar[i].trim() === '---') {
      bitis = i;
      break;
    }
  }
  if (bitis === -1) return { veri: {}, govde: metin, var: false, hata: 'front matter kapanmamış' };
  const veri = {};
  let hata = '';
  const icerik = satirlar.slice(1, bitis);
  const temizDeger = (deger, anahtar) => {
    if (deger.startsWith('"') || deger.startsWith("'")) {
      const tirnak = deger[0];
      const kapanis = deger.indexOf(tirnak, 1);
      if (kapanis === -1) {
        // Çok satırlı YAML değeri desteklenmez: sessizce bozmak yerine hata ver.
        hata = hata || `front matter değeri tek satırda kapanmıyor: ${anahtar}`;
        return deger.slice(1);
      }
      return deger.slice(1, kapanis);
    }
    // Satır içi yorum: yalnız boşluktan sonra gelen '#' yorum sayılır.
    return deger.replace(/\s+#.*$/, '').trim();
  };
  for (let i = 0; i < icerik.length; i++) {
    const satir = icerik[i];
    if (!satir.trim() || satir.trim().startsWith('#')) continue;
    if (/^\s*-\s+/.test(satir)) continue; // anahtarsız liste maddesi
    const iki = satir.indexOf(':');
    if (iki === -1) continue;
    const anahtar = satir.slice(0, iki).trim();
    let deger = satir.slice(iki + 1).trim();
    if (!anahtar) continue;
    if (!deger) {
      // Obsidian Properties'in yazdığı blok liste: key:\n  - madde
      const liste = [];
      let j = i + 1;
      for (; j < icerik.length; j++) {
        const sonraki = icerik[j];
        if (!sonraki.trim() || sonraki.trim().startsWith('#')) continue;
        const madde = sonraki.match(/^\s*-\s*(.*)$/);
        if (!madde) break;
        let ham = madde[1].trim();
        if (ham.startsWith('"') || ham.startsWith("'")) {
          const tirnak = ham[0];
          const kapanis = ham.indexOf(tirnak, 1);
          ham = kapanis === -1 ? ham.slice(1) : ham.slice(1, kapanis);
        } else {
          ham = ham.replace(/\s+#.*$/, '').trim();
        }
        if (ham) liste.push(ham);
      }
      if (liste.length) {
        veri[anahtar] = liste;
        i = j - 1;
        continue;
      }
    }
    deger = temizDeger(deger, anahtar);
    if (deger === 'true') deger = true;
    else if (deger === 'false') deger = false;
    else if (/^\[.*\]$/.test(deger)) {
      deger = deger
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    }
    veri[anahtar] = deger;
  }
  return hata
    ? { veri, govde: satirlar.slice(bitis + 1).join('\n'), var: true, hata }
    : { veri, govde: satirlar.slice(bitis + 1).join('\n'), var: true };
}

function ilkBaslik(govde) {
  const m = govde.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : '';
}

function kisalt(s, n = 90) {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

/** YYYY-MM-DD ile bugün arasındaki gün farkı; tarih yoksa null. */
function gunFarki(tarih) {
  const m = String(tarih ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const o = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const b = new Date();
  const bugunUtc = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.floor((bugunUtc - o) / 86400000);
}

/** Dosya mtime'ı kaç gün önce; dosya yoksa null. */
function mtimeGun(yol) {
  try {
    return Math.floor((Date.now() - statSync(yol).mtimeMs) / 86400000);
  } catch {
    return null;
  }
}

// ---------- eşzamanlılık ve güvenli yazma (Faz 2) ----------

/** Env'den sayı okur; geçersizse uyarıp varsayılana döner (NaN sonsuz döngüsünü önler). */
function sayiOrtam(ad, varsayilan, min) {
  const ham = process.env[ad];
  if (ham === undefined || ham === '') return varsayilan;
  const n = Number(ham);
  if (!Number.isFinite(n) || n < min) {
    console.error(`! ${ad}=${ham} geçersiz; varsayılan ${varsayilan} kullanılıyor`);
    return varsayilan;
  }
  return n;
}

const CALISMA = join(KOK, '.calisma');
const KILIT_YOLU = join(CALISMA, 'kilit');
const YEDEK_DIZIN = join(CALISMA, 'yedek');
const NOT_JOURNAL = join(CALISMA, 'not-duzenle.jsonl');
// Yaş kuralı YALNIZ pid okunamıyorsa uygulanır; canlı sürecin kilidi asla
// yaş yüzünden devralınmaz (uzun süren pull/push bunu tetiklemesin).
const KILIT_BAYAT_MS = sayiOrtam('AKLIMDA_KILIT_BAYAT_MS', 600000, 5000);
const KILIT_BEKLE_MS = sayiOrtam('AKLIMDA_KILIT_BEKLE_MS', 3000, 0);

function sha256(metin) {
  return createHash('sha256').update(metin, 'utf8').digest('hex');
}

function pidYasiyor(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM'; // süreç var ama izin yok
  }
}

function uyu(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function kilitYasi() {
  try {
    return Date.now() - statSync(KILIT_YOLU).mtimeMs;
  } catch {
    return 0;
  }
}

function kilitBilgisi() {
  try {
    return JSON.parse(oku(KILIT_YOLU));
  } catch {
    return null;
  }
}

/**
 * Kilit alır. Kurulum `wx` (atomik) ile; bayat kilit yalnız pid ölü/okunamıyorsa
 * ve `rename` ile atomik olarak devralınır. Canlı sürecin kilidi devralınmaz.
 */
function kilitAl(etiket = KOMUT || 'bilinmiyor') {
  mkdirSync(CALISMA, { recursive: true });
  const bilgi = JSON.stringify({ pid: process.pid, zaman: new Date().toISOString(), komut: etiket });
  const bitis = Date.now() + KILIT_BEKLE_MS;
  let sonUyari = 0;
  for (;;) {
    try {
      writeFileSync(KILIT_YOLU, bilgi, { flag: 'wx', encoding: 'utf8' });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    const mevcut = kilitBilgisi();
    const yas = kilitYasi();
    const pidBilinen = Boolean(mevcut && Number.isInteger(mevcut.pid) && mevcut.pid > 0);
    const canli = pidBilinen && pidYasiyor(mevcut.pid);
    const bayat = pidBilinen ? !canli : yas > KILIT_BAYAT_MS;
    if (bayat) {
      // Atomik devralma: rename yarışı yalnız tek süreç kazanır
      const kenar = `${KILIT_YOLU}.bayat-${process.pid}-${Date.now()}`;
      try {
        renameSync(KILIT_YOLU, kenar);
        try {
          unlinkSync(kenar);
        } catch {
          /* kenar dosya kalsa da kilit serbest */
        }
        console.error(`! bayat kilit devralındı (pid ${mevcut?.pid ?? '?'}, ${Math.round(yas / 1000)} sn)`);
        continue; // yeni kilidi wx ile kur
      } catch {
        /* başka süreç devraldı; bekle */
      }
    } else if (canli) {
      // aynı bekleme döngüsünde mesaj spam'i olmasın
      if (Date.now() - sonUyari > 5000) {
        sonUyari = Date.now();
        console.error(
          `! kilit ${Math.round(yas / 1000)} sn'dir canlı bir süreçte (pid ${mevcut.pid}); devralınmaz`,
        );
      }
    }
    if (Date.now() >= bitis) return false;
    uyu(100);
  }
}

/** Uzun süren kaydet adımlarında kilidin mtime'ını tazeler (sahiplik doğrulanır). */
function kilitTazele() {
  const mevcut = kilitBilgisi();
  if (!mevcut || mevcut.pid !== process.pid) return false;
  try {
    writeFileSync(
      KILIT_YOLU,
      JSON.stringify({ ...mevcut, zaman: new Date().toISOString() }),
      'utf8',
    );
    return true;
  } catch {
    return false;
  }
}

function kilitBirak() {
  try {
    if (!existsSync(KILIT_YOLU)) return;
    const bilgi = JSON.parse(oku(KILIT_YOLU));
    if (bilgi.pid === process.pid) unlinkSync(KILIT_YOLU);
  } catch {
    /* kilit zaten yoksa/dosya bozuksa yapacak bir şey yok */
  }
}

function kilitHatasi() {
  const i = kilitBilgisi() ?? {};
  const ek = ` (pid ${i.pid ?? '?'} · komut ${i.komut ?? '?'} · ${Math.round(kilitYasi() / 1000)} sn)`;
  console.error(
    `✖ Başka bir Aklımda işlemi çalışıyor${ek}. Bitmesini bekle; asılı kaldıysa: node araclar/aklimda.mjs kilit --birak --zorla`,
  );
  process.exitCode = 3;
}

/** Kilit durumunu gösterir; --birak (canlı süreçte --zorla) ile bırakır. */
function kilitDurum() {
  if (!existsSync(KILIT_YOLU)) {
    console.log('Kilit yok (serbest).');
    return;
  }
  const bilgi = kilitBilgisi() ?? {};
  const yas = Math.round(kilitYasi() / 1000);
  const canli = pidYasiyor(bilgi.pid);
  console.log(
    `Kilit: pid ${bilgi.pid ?? '?'} · komut ${bilgi.komut ?? '?'} · ${yas} sn önce · ` +
      `${canli ? 'süreç canlı' : 'süreç yok (bayat)'} · ${KILIT_YOLU}`,
  );
  if (BAYRAKLAR.has('--birak')) {
    if (canli && !BAYRAKLAR.has('--zorla')) {
      console.error('✖ Kilit canlı bir süreçte; zorla bırakmak için: kilit --birak --zorla');
      process.exitCode = 2;
      return;
    }
    unlinkSync(KILIT_YOLU);
    console.log('Kilit bırakıldı.');
  }
}

/** Repo içindeki güvenli yolu çözer; `..`, mutlak dış yol ve symlink/junction kaçışını reddeder. */
function repoYolu(rel, etiket = 'dosya') {
  const coz = (y) => {
    try {
      return realpathSync(y);
    } catch {
      return resolve(y);
    }
  };
  const kok = coz(KOK);
  const tam = resolve(KOK, String(rel ?? ''));
  if (!existsSync(tam)) throw new Error(`${etiket} yok: ${rel}`);
  const gercek = coz(tam);
  const k = process.platform === 'win32' ? (s) => s.toLowerCase() : (s) => s;
  const kokK = k(kok);
  const gercekK = k(gercek);
  if (gercekK !== kokK && !gercekK.startsWith(kokK + sep)) {
    throw new Error(`${etiket} repo dışında (symlink/junction olabilir): ${rel}`);
  }
  if (!statSync(tam).isFile()) throw new Error(`${etiket} dosya değil: ${rel}`);
  return gercek;
}

/** Dosyanın güncel sha256'sını (ve boyut/satır) JSON olarak basar; yazmaz. */
function notOku(rel) {
  const tam = repoYolu(rel);
  const icerik = oku(tam);
  console.log(
    JSON.stringify({
      dosya: gorece(tam),
      sha256: sha256(icerik),
      boyut: Buffer.byteLength(icerik),
      satir: icerik.split(/\r?\n/).length,
    }),
  );
}

/**
 * Hash önkoşullu, atomik ve yedekli dosya düzenleme.
 * `--edits edits.json`: [{"eski":"...","yeni":"..."}] — her `eski` tam bir kez geçmeli.
 */
function notDuzenle(rel, editsYolu) {
  const hata = (mesaj, kod = 2) => {
    console.error(`✖ ${mesaj}`);
    process.exitCode = kod;
  };
  const beklenen = bayrakDegeri('--sha256');
  if (!rel || !editsYolu) return hata('Kullanım: not-duzenle <dosya> --sha256 <hash> --edits <edits.json>');
  if (!beklenen) return hata('--sha256 zorunlu (önce: not-oku <dosya>)');
  let tam;
  try {
    tam = repoYolu(rel);
  } catch (e) {
    return hata(e.message);
  }
  const icerik = oku(tam);
  const guncel = sha256(icerik);
  if (beklenen !== guncel) {
    return hata(`sha256 uyuşmuyor — dosya değişmiş. Beklenen ${beklenen}, güncel ${guncel}. Yeniden oku.`);
  }
  let edits;
  try {
    edits = JSON.parse(oku(repoYolu(editsYolu, 'edits dosyası')));
  } catch (e) {
    return hata(`edits dosyası okunamadı/JSON değil: ${kisalt(e.message, 160)}`);
  }
  // tek nesne de kabul edilir: {"eski":"...","yeni":"..."}
  if (edits && !Array.isArray(edits) && typeof edits === 'object') edits = [edits];
  if (!Array.isArray(edits) || !edits.length) return hata('edits boş değil bir dizi olmalı: [{"eski":"...","yeni":"..."}]');
  let yeniMetin = icerik;
  for (const [i, e] of edits.entries()) {
    const eski = String(e?.eski ?? '');
    const yeni = String(e?.yeni ?? '');
    if (!eski) return hata(`edits[${i}].eski boş olamaz`);
    const sayi = yeniMetin.split(eski).length - 1;
    if (sayi !== 1) return hata(`edits[${i}]: 'eski' metni ${sayi} kez geçiyor (tam 1 olmalı)`);
    // Fonksiyonla değiştir: `$&`, `$$`, `$1` gibi diziler yorumlanmasın
    yeniMetin = yeniMetin.replace(eski, () => yeni);
  }
  if (yeniMetin === icerik) {
    console.log(JSON.stringify({ ok: true, degisiklik: false, dosya: gorece(tam), sha256: guncel }));
    return;
  }
  let gecici = null;
  try {
    mkdirSync(YEDEK_DIZIN, { recursive: true });
    const yedek = join(
      YEDEK_DIZIN,
      `${new Date().toISOString().replace(/[:.]/g, '-')}-${basename(tam)}`,
    );
    copyFileSync(tam, yedek);
    gecici = `${tam}.aklimda-tmp-${process.pid}-${Date.now()}`;
    writeFileSync(gecici, yeniMetin, 'utf8');
    renameSync(gecici, tam); // aynı dizinde atomik replace
    gecici = null;
    const yeniSha = sha256(yeniMetin);
    try {
      appendFileSync(
        NOT_JOURNAL,
        JSON.stringify({
          zaman: new Date().toISOString(),
          dosya: gorece(tam),
          eski_sha256: guncel,
          yeni_sha256: yeniSha,
          yedek: gorece(yedek),
          edit: edits.length,
        }) + '\n',
      );
    } catch (e) {
      // Dosya zaten yazıldı; journal kaydı kaybı ölümcül değil
      console.error(`! journal yazılamadı (dosya değişti): ${kisalt(e.message, 160)}`);
    }
    console.log(
      JSON.stringify({
        ok: true,
        degisiklik: true,
        dosya: gorece(tam),
        eski_sha256: guncel,
        yeni_sha256: yeniSha,
        edit: edits.length,
        yedek: gorece(yedek),
      }),
    );
  } catch (e) {
    if (gecici) {
      try {
        unlinkSync(gecici);
      } catch {
        /* artık dosya kalmadıysa sorun değil */
      }
    }
    const ipucu = /EPERM|EBUSY|EACCES/.test(String(e.code ?? ''))
      ? ' — dosyayı tutan uygulamayı kapatıp tekrar dene'
      : '';
    return hata(`yazma başarısız: ${kisalt(e.message, 200)}${ipucu}`, 1);
  }
}

// ---------- durum ----------

const ARSIV_DIZIN = join(KOK, 'kayitlar', 'arsiv');

/** Oturum dosyaları: aktif dizin + (istenirse) `kayitlar/arsiv/YYYY-MM/` altı. */
function oturumDosyalari(arsiv = false) {
  const dizinler = [{ dizin: join(KOK, 'kayitlar', 'oturumlar'), arsiv: false }];
  if (arsiv && existsSync(ARSIV_DIZIN)) {
    let aylar = [];
    try {
      aylar = readdirSync(ARSIV_DIZIN).filter((d) => /^\d{4}-\d{2}$/.test(d)).sort();
    } catch (e) {
      console.error(`! arşiv okunamadı (${kisalt(e.message, 120)}); yalnız aktif oturumlar kullanılıyor`);
    }
    for (const ay of aylar) dizinler.push({ dizin: join(ARSIV_DIZIN, ay), arsiv: true });
  }
  const dosyalar = [];
  for (const { dizin, arsiv: ars } of dizinler) {
    if (!existsSync(dizin)) continue;
    let adlar = [];
    try {
      adlar = readdirSync(dizin).filter((x) => x.endsWith('.md')).sort();
    } catch (e) {
      console.error(`! ${gorece(dizin)} okunamadı (${kisalt(e.message, 120)}); atlandı`);
      continue;
    }
    for (const f of adlar) dosyalar.push({ yol: join(dizin, f), dosya: f, arsiv: ars });
  }
  // Dosya adı YYYY-MM-DD-HHMM-… olduğundan ada göre azalan sıra = yeniden eskiye
  return dosyalar.sort((a, b) => b.dosya.localeCompare(a.dosya));
}

function etiketDizisi(deger) {
  return Array.isArray(deger) ? deger.map(String) : deger ? [String(deger)] : [];
}

function oturumDurumu(deger) {
  return deger === 'tamamlandi' ? 'tamam' : deger ?? '';
}

/**
 * Oturum kayıtlarını okur. `arsiv=true` arşivi de katar (recap, DURUM/context
 * açık işleri, kontrol); varsayılan yalnız aktif dizindir. Okunamayan dosya
 * (kilit/izin) komutu çökertmez: uyarı verip atlanır.
 */
function oturumlariOku(arsiv = false) {
  const kayitlar = [];
  for (const { yol, dosya, arsiv: ars } of oturumDosyalari(arsiv)) {
    let icerik;
    try {
      icerik = oku(yol);
    } catch (e) {
      console.error(`! oturum kaydı okunamadı, atlandı: ${gorece(yol)} (${kisalt(e.message, 100)})`);
      continue;
    }
    const { veri, govde } = frontMatter(icerik);
    kayitlar.push({
      dosya,
      yol,
      arsiv: ars,
      tarih: veri.tarih ?? dosya.slice(0, 10),
      saat: veri.saat ?? dosya.slice(11, 13) + ':' + dosya.slice(13, 15),
      arac: veri.arac ?? '',
      repolar: etiketDizisi(veri.repolar),
      projeler: etiketDizisi(veri.projeler),
      durum: oturumDurumu(veri.durum),
      sonraki_adim: veri.sonraki_adim ?? '',
      gizli: veri.gizli === true,
      sonuc: veri.sonuc ?? '',
      kaynaklar: etiketDizisi(veri.kaynaklar),
      // Faz 7 bakım: bir oturum, daha eski bir oturumun "sonraki adım"ını
      // tamamladıysa `kapatir: [eski-dosya.md]` yazar; o adım açık iş sayılmaz.
      kapatir: etiketDizisi(veri.kapatir),
      kapandi: false,
      govde,
      baslik: (ilkBaslik(govde) || dosya).replace(/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s*[—–-]\s*/, ''),
    });
  }
  // Kapanışları uygula (dosya adı bazlı; arşivdeki kayıtlar da kapatılabilir).
  const kapatilan = new Set();
  for (const k of kayitlar) {
    for (const ad of k.kapatir) {
      const temiz = basename(String(ad).trim());
      if (temiz) kapatilan.add(temiz);
    }
  }
  for (const k of kayitlar) if (kapatilan.has(k.dosya)) k.kapandi = true;
  return kayitlar;
}

function projeKartlari() {
  const dizin = join(KOK, 'projeler');
  if (!existsSync(dizin)) return [];
  return readdirSync(dizin)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => {
      const metin = oku(join(dizin, f));
      const m = metin.match(/Son gözden geçirme:\s*(\d{4}-\d{2}-\d{2})/i);
      const { veri, govde } = frontMatter(metin);
      if (veri.tur === 'indeks') return null;
      if (!m && !veri.tur) return null;
      return {
        dosya: f,
        ad: basename(f, '.md'),
        baslik: ilkBaslik(govde) || basename(f, '.md'),
        gozden: m?.[1] ?? veri.tarih ?? '',
        durum: veri.durum ?? '',
      };
    })
    .filter(Boolean);
}

function kararKayitlari() {
  const dizin = join(KOK, 'kararlar');
  if (!existsSync(dizin)) return [];
  const kayitlar = readdirSync(dizin)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const metin = oku(join(dizin, f));
      const { veri, govde } = frontMatter(metin);
      const baslik = (ilkBaslik(govde) || f).replace(/^\d{4}-\d{2}-\d{2}\s*[—–-]\s*/, '');
      const tarih = String(veri.tarih ?? f.slice(0, 10));
      const saat = String(veri.saat ?? '');
      return {
        dosya: f, tarih, saat, baslik, anahtar: `${tarih} ${saat || '00:00'}`,
        repolar: etiketDizisi(veri.repolar),
        projeler: etiketDizisi(veri.projeler),
        // Yeni karar `yerine_gecer: [eski.md]` ile eskileri geçersiz kılar.
        yerineGecer: etiketDizisi(veri.yerine_gecer).map((ad) => basename(String(ad).trim())).filter(Boolean),
        gecersiz: false,
      };
    })
    .sort((a, b) => b.anahtar.localeCompare(a.anahtar) || b.dosya.localeCompare(a.dosya));
  const gecersizler = new Set();
  for (const k of kayitlar) {
    for (const ad of k.yerineGecer) if (ad !== k.dosya) gecersizler.add(ad);
  }
  for (const k of kayitlar) if (gecersizler.has(k.dosya)) k.gecersiz = true;
  return kayitlar;
}

// ---------- bağlam (context) ----------
// Faz 1.1: ajana oturum başında taşınacak deterministik durum kartı.
// Sözleşme: model çağırmaz, dosya yazmaz, çıktı ≤2.000 karakter, aynı girdi → aynı çıktı.

const BAGLAM_LIMIT = 2000;

function trKucuk(s) {
  return String(s ?? '').toLocaleLowerCase('tr').trim();
}

function bayrakDegeri(ad) {
  const i = argv.findIndex((a) => a === ad || a.startsWith(ad + '='));
  if (i === -1) return '';
  const a = argv[i];
  if (a.includes('=')) return a.slice(a.indexOf('=') + 1).trim();
  const sonraki = argv[i + 1];
  return sonraki && !sonraki.startsWith('--') ? sonraki.trim() : '';
}

/** Değer alan bayrakların değerlerini atlayarak serbest (bayraksız) argümanları döndürür. */
function serbestArgumanlar(degerliBayraklar = []) {
  const cikti = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      if (!a.includes('=') && degerliBayraklar.includes(a)) i++; // değerini atla
      continue;
    }
    cikti.push(a);
  }
  return cikti.join(' ').trim();
}

/** Markdown bölümünü (## Başlık … sonraki ## başlığına kadar) düz metne indirger. */
function bolumMetni(govde, basliklar) {
  const hedefler = basliklar.map(trKucuk);
  let toplama = null;
  for (const satir of String(govde ?? '').split(/\r?\n/)) {
    const m = satir.match(/^##\s+(.+?)\s*$/);
    if (m) {
      if (toplama !== null) break;
      if (hedefler.includes(trKucuk(m[1]))) {
        toplama = [];
        continue;
      }
    }
    if (toplama !== null) toplama.push(satir);
  }
  if (!toplama) return '';
  return toplama
    .map((s) => s.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean)
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Uzun metni boşlukları bozmadan kısaltır (deterministik). */
function duz(s, n = 300) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

/** Sert sınır: yalnız satır sonundan keser, sonuna … ekler; sonuç ≤ limit. */
function baglamSinirla(metin, limit = BAGLAM_LIMIT) {
  if (metin.length <= limit) return metin;
  const kesik = metin.slice(0, limit - 1);
  const sonSatir = kesik.lastIndexOf('\n');
  const govde = sonSatir > 0 ? kesik.slice(0, sonSatir) : kesik;
  return (govde.trimEnd() + '…').slice(0, limit);
}

function projeAnahtari(ad) {
  const metin = String(ad ?? '').trim();
  return /^[\x00-\x7f]*$/.test(metin) ? metin.toLowerCase() : trKucuk(metin);
}

/** --proje adı eşlemesi: kart adı, başlığı ya da karttaki repo yolu. */
function projeKartiBul(ad, { kesin = false, kartlar = projeKartlari() } = {}) {
  const hedef = projeAnahtari(ad);
  if (!hedef) return null;
  const tam = kartlar.find((k) => projeAnahtari(k.ad) === hedef);
  if (tam) return tam;
  const basliklar = kartlar.filter((k) => projeAnahtari(k.baslik) === hedef);
  if (basliklar.length) return basliklar.length === 1 ? basliklar[0] : null;
  if (!kesin) {
    const kismi = kartlar.filter(
      (k) => projeAnahtari(k.ad).includes(hedef) || projeAnahtari(k.baslik).includes(hedef),
    );
    if (kismi.length === 1) return kismi[0];
  }
  const desen = regexMetni(aramaKucuk(hedef));
  const repolu = kartlar.filter((k) => {
    const icerik = oku(join(KOK, 'projeler', k.dosya));
    const metin = aramaKucuk(kesin ? bolumMetni(icerik, ['Repo', 'Repolar', 'Çalışma dizini']) : icerik);
    return new RegExp(`[\\\\/]${desen}(?:[\\s\`)'"\\]]|$)`).test(metin);
  });
  return repolu.length === 1 ? repolu[0] : null;
}

function regexMetni(metin) {
  return metin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function calismaProjesi() {
  const dizin = process.cwd();
  const kok = git(['-C', dizin, 'rev-parse', '--show-toplevel']);
  if (!kok.ok) return basename(dizin);
  const bagli = git(['-C', kok.cikti, 'config', '--local', '--get', 'aklimda.proje']);
  return bagli.cikti || githubUzak(kok.cikti)?.repo || basename(kok.cikti);
}

function projeBagla(kod) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(kod)) {
    console.error('✖ Kullanım: bagla <proje-kodu> (küçük ASCII harf, rakam ve tire).');
    process.exitCode = 2;
    return;
  }
  const dizin = process.cwd();
  const kok = git(['-C', dizin, 'rev-parse', '--show-toplevel']);
  if (!kok.ok) {
    console.error('✖ Projeyi bağlamak için bir Git çalışma dizininde olmalısın.');
    process.exitCode = 2;
    return;
  }
  const sonuc = git(['-C', kok.cikti, 'config', '--local', 'aklimda.proje', kod]);
  if (!sonuc.ok) {
    console.error('✖ Yerel proje kodu yazılamadı: ' + sonuc.cikti);
    process.exitCode = 4;
    return;
  }
  console.log(`Çalışma deposu bu proje koduna bağlandı · ${kod}`);
}

function projeKapsami(projeAdi) {
  const kartlar = projeKartlari();
  const kart = projeKartiBul(projeAdi, { kesin: true, kartlar });
  const hedef = projeAnahtari(projeAdi);
  const adlar = new Set([hedef]);
  if (kart) {
    const baslik = projeAnahtari(kart.baslik);
    const ortakBaslik = kartlar.some((diger) => diger !== kart
      && [diger.ad, diger.baslik].some((ad) => projeAnahtari(ad) === baslik));
    adlar.add(projeAnahtari(kart.ad));
    if (!ortakBaslik) adlar.add(baslik);
  } else if (kartlar.some((diger) => projeAnahtari(diger.baslik) === hedef)) {
    adlar.clear();
  }
  return {
    kart,
    eslesir(kayit) {
      const etiketler = kayit.projeler?.length ? kayit.projeler : (kayit.repolar ?? []);
      return etiketler.length > 0 && etiketler.every((etiket) => adlar.has(projeAnahtari(etiket)));
    },
  };
}

function baglam(projeAdi) {
  const baslik = '# Aklımda bağlam — nerede kaldık';
  if (!projeAdi) return baslik + '\n\n_Çalışma dizininden proje belirlenemedi._';

  const { kart, eslesir } = projeKapsami(projeAdi);
  const oturumlar = oturumlariOku(true).filter(eslesir);
  const karar = kararKayitlari().find((k) => !k.gecersiz && eslesir(k));
  if (!kart && !oturumlar.length && !karar) {
    return `${baslik}\n\n${duz(projeAdi, 120)} için kayıtlı proje durumu bulunamadı.`;
  }

  // Son 5 açık iş (durum: devam) — aynı yer + aynı adım tekrarlanmaz.
  const isler = [];
  const gorulen = new Set();
  for (const o of oturumlar.filter((x) => x.durum === 'devam' && !x.kapandi)) {
    const yer = kart?.ad ?? projeAdi;
    const metin = String(o.sonraki_adim ?? '').trim();
    if (!metin) continue;
    const anahtar = trKucuk(yer) + '|' + trKucuk(metin).slice(0, 80);
    if (gorulen.has(anahtar)) continue;
    gorulen.add(anahtar);
    isler.push({ yer, metin, tarih: o.tarih });
    if (isler.length >= 5) break;
  }

  const L = [];
  L.push(baslik);
  L.push(`Çalışılan proje: ${duz(kart?.baslik || projeAdi, 120)}`);
  L.push('');

  L.push('## Açık işler (son 5)');
  if (!isler.length) L.push('_Açık iş yok._');
  for (const i of isler) {
    L.push(`- \`${i.yer}\` ${duz(i.metin, 120)} · ${i.tarih}`);
  }
  L.push('');

  if (kart) {
    const metin = oku(join(KOK, 'projeler', kart.dosya));
    const { govde } = frontMatter(metin.replace(NOT_BAGLANTI_BLOGU, ''));
    L.push(`## Proje: ${kart.baslik} (gözden geçirme: ${kart.gozden || 'tarih yok'})`);
    const amac = duz(bolumMetni(govde, ['Amaç', 'Purpose']), 300);
    const durum = duz(bolumMetni(govde, ['Mevcut durum', 'Current status']), 380);
    const dikkat = duz(bolumMetni(govde, ['Dikkat edilmesi gerekenler', 'Dikkat', 'Notes']), 320);
    if (amac) L.push(`- **Amaç:** ${amac}`);
    if (durum) L.push(`- **Mevcut durum:** ${durum}`);
    if (dikkat) L.push(`- **Dikkat:** ${dikkat}`);
    if (!amac && !durum && !dikkat) L.push('_Kartta özet bölümü bulunamadı._');
    L.push('');
  }
  if (karar) {
    L.push('## Son karar');
    L.push(`${karar.tarih} — ${duz(karar.baslik, 120)}`);
    L.push('');
  }

  const oturum = oturumlar[0];
  if (oturum) {
    L.push('## Son oturum');
    L.push(
      `${oturum.tarih} ${oturum.saat} ${oturum.arac || '—'} — ${duz(oturum.baslik, 110)}`,
    );
    if (oturum.durum === 'devam' && !oturum.kapandi && oturum.sonraki_adim) {
      L.push(`Sonraki adım: ${duz(oturum.sonraki_adim, 200)}`);
    }
  }

  return baglamSinirla(L.join('\n'));
}

/** "Sonraki adım" metinlerini (yer + benzerlik) gruplar; en yeniyi tutar. */
function adimGruplari(oturumlar) {
  const yerAdi = (o) => (o.repolar[0] ?? o.projeler[0] ?? o.dosya ?? '—').toString().trim();
  const kelimeler = (s) =>
    new Set(
      String(s ?? '')
        .toLocaleLowerCase('tr')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((k) => k.length > 2),
    );
  const benzer = (a, b) => {
    const A = kelimeler(a);
    const B = kelimeler(b);
    if (!A.size || !B.size) return false;
    let kesisim = 0;
    for (const k of A) if (B.has(k)) kesisim++;
    return kesisim / new Set([...A, ...B]).size >= 0.6;
  };
  const gruplar = [];
  for (const o of oturumlar) {
    const metin = String(o.sonraki_adim ?? '').trim();
    if (!metin) continue;
    const yer = yerAdi(o);
    const grup = gruplar.find((g) => g.yer === yer && benzer(g.metin, metin));
    if (grup) {
      grup.adet++;
      if (o.tarih > grup.tarih) {
        grup.tarih = o.tarih;
        grup.metin = metin;
        grup.gizli = Boolean(o.gizli);
        grup.arsiv = Boolean(o.arsiv);
      }
    } else {
      gruplar.push({
        yer,
        metin,
        tarih: o.tarih,
        adet: 1,
        gizli: Boolean(o.gizli),
        arsiv: Boolean(o.arsiv),
      });
    }
  }
  return gruplar;
}

function ozetKarsilastir(metin) {
  return metin.replaceAll('\r\n', '\n')
    .replace(/^> Son üretim: \d{4}-\d{2}-\d{2} \d{2}:\d{2}(?= ·)/m, '> Son üretim:');
}

function durumHazirla() {
  const oturumlar = oturumlariOku(true);
  const kartlar = projeKartlari();
  const kararlar = kararKayitlari();

  const acik = oturumlar.filter((o) => o.durum === 'devam' && !o.kapandi);
  const gorulenProje = new Set();
  const acikSatirlar = [];
  for (const o of acik) {
    const anahtar = (o.repolar[0] ?? o.projeler[0] ?? o.dosya).toString();
    if (gorulenProje.has(anahtar)) continue;
    gorulenProje.add(anahtar);
    acikSatirlar.push(o);
  }

  const adimlar = { gruplar: adimGruplari(acik) };
  // DURUM bütçesi: "Son oturumlar" yalnız aktif dizinden (arşiv şişirmesin);
  // açık işler/adımlar arşivden de okunur ki bekleyen iş kaybolmasın.
  const sonOturumlar = oturumlar.filter((o) => !o.arsiv).slice(0, 12);
  const sonKararlar = kararlar.filter((k) => !k.gecersiz).slice(0, 6);

  const L = [];
  L.push('# DURUM.md — nerede kaldık');
  L.push('');
  L.push('> Bu dosya **üretilir**. Aklımda bu dosyayı `durum` ve `kaydet` komutlarıyla oluşturur.');
  L.push('> Elle eklemek istediğiniz not: `kayitlar/sistem/durum-ek.md`.');
  L.push(`> Son üretim: ${simdi()} · ${oturumlar.length} oturum · ${kartlar.length} proje kartı · ${kararlar.length} karar`);
  L.push('');

  const ek = join(KOK, 'kayitlar', 'sistem', 'durum-ek.md');
  if (existsSync(ek)) {
    L.push('## Elle eklenen not');
    L.push('');
    L.push(oku(ek).trim());
    L.push('');
  }

  L.push('## Şu an açık işler');
  L.push('');
  if (!acikSatirlar.length) {
    L.push('_Açık iş yok. Son oturumlardan biri `durum: devam` ise burada görünür._');
  } else {
    L.push('| Tarih | Repo/Proje | Özet | Sonraki adım |');
    L.push('|------|-----------|------|--------------|');
    for (const o of acikSatirlar) {
      const yer = o.repolar[0] ?? o.projeler[0] ?? '—';
      L.push(`| ${o.tarih} | ${yer} | ${kisalt(o.baslik, 60)} | ${kisalt(o.sonraki_adim, 70)} |`);
    }
  }
  L.push('');

  if (adimlar.gruplar.length) {
    L.push('## Bekleyen sonraki adımlar');
    L.push('');
    for (const g of adimlar.gruplar.slice(0, 12)) {
      const ek = g.adet > 1 ? ` (+${g.adet - 1} benzer kayıt)` : '';
      L.push(`- ${g.yer && g.yer !== '—' ? `\`${g.yer}\` ` : ''}${g.metin}${ek} · ${g.tarih}`);
    }
    if (adimlar.gruplar.length > 12) L.push(`- … +${adimlar.gruplar.length - 12} adım daha`);
    L.push('');
  }

  L.push('## Son oturumlar');
  L.push('');
  if (!sonOturumlar.length) L.push('_Henüz oturum kaydı yok._');
  else {
    L.push('| Tarih | Saat | Araç | Repo | Özet | Durum |');
    L.push('|------|------|------|------|------|-------|');
    for (const o of sonOturumlar) {
      const yer = o.repolar[0] ?? '—';
      L.push(`| ${o.tarih} | ${o.saat} | ${o.arac || '—'} | ${yer} | ${kisalt(o.baslik, 55)} | ${o.durum || '—'} |`);
    }
  }
  L.push('');

  L.push('## Projeler');
  L.push('');
  const kartlarVar = kartlar.filter((k) => k.gozden);
  if (!kartlarVar.length) L.push('_Proje kartı bulunamadı._');
  else {
    L.push('| Proje | Son gözden geçirme | Durum |');
    L.push('|-------|--------------------|-------|');
    for (const k of kartlarVar.sort((a, b) => b.gozden.localeCompare(a.gozden))) {
      L.push(`| [${k.baslik}](projeler/${k.dosya}) | ${k.gozden} | ${k.durum || '—'} |`);
    }
  }
  L.push('');

  L.push('## Son kararlar');
  L.push('');
  if (!sonKararlar.length) L.push('_Karar kaydı yok._');
  else {
    for (const k of sonKararlar) L.push(`- ${k.tarih} — [${k.baslik}](kararlar/${k.dosya})`);
  }
  L.push('');

  const icerik = L.join('\n');
  const dosya = join(KOK, 'DURUM.md');
  const onceki = existsSync(dosya) ? oku(dosya) : null;
  const degisti = onceki === null || ozetKarsilastir(onceki) !== ozetKarsilastir(icerik);
  const metin = degisti ? icerik : onceki;
  return {
    dosya,
    metin,
    degisti,
    sonCommitOturumu: oturumlar.find((o) => !o.arsiv && o.tarih === bugun()),
    acik: acikSatirlar.length,
    oturum: oturumlar.length,
    kart: kartlar.length,
    karar: kararlar.length,
    bayt: Buffer.byteLength(metin, 'utf8'),
  };
}

function durumYaz() {
  const durum = durumHazirla();
  if (durum.degisti) yaz(durum.dosya, durum.metin);
  if (durum.bayt > DURUM_BUTCE_BAYT) {
    console.error(
      `! DURUM.md ${durum.bayt} bayt — ${DURUM_BUTCE_BAYT} bayt bütçesini aştı; arşivle veya kayıtları sadeleştir`,
    );
  }
  return durum;
}

// ---------- doğrulama ----------

const GEREKLI_OTURUM = ['tarih', 'tur', 'durum'];
// Faz 3: `kaynaklar` + `sonuc` bu tarihten itibaren yeni kayıtlarda beklenir.
// Eski kayıtlar geriye dönük cezalandırılmaz (recap `Ne yapıldı` ilk maddesini kullanır).
const KAYNAK_SONUC_TARIHI = '2026-11-30';
const SIR_DESENLERI = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key bloğu'],
  [/\b(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,})/, 'API anahtarı/token deseni'],
  [/(password|passwd|şifre|api[_-]?key|secret|token)\s*[:=]\s*["']?[^\s"'<>]{8,}/i, 'şifre/anahtar ataması'],
];

/**
 * Tazelik denetimi (Faz 0.1): bayat proje kartı ve envanter uyarıları.
 * Hata değil uyarı: eski kayıt hafızayı sessizce yanlış yapar ama commit'i engellemez.
 * `dogrula` ve `kontrol` aynı listeyi kullanır (tek doğruluk kaynağı).
 */
function tazelikUyarilari(durum = null) {
  const uyarilar = [];
  const TAZE_KART = 30; // gün
  const TAZE_ENVANTER = 7; // gün

  const projeDizini = join(KOK, 'projeler');
  if (existsSync(projeDizini)) {
    for (const ad of readdirSync(projeDizini).filter((f) => f.endsWith('.md')).sort()) {
      const yol = join(projeDizini, ad);
      let metin;
      try {
        metin = oku(yol);
      } catch {
        uyarilar.push(`${gorece(yol)}: okunamadı (bozuk symlink veya izin?)`);
        continue;
      }
      const fm = frontMatter(metin);
      if (fm.veri.tur === 'indeks') continue;
      const m = metin.match(/Son gözden geçirme:\s*(\d{4}-\d{2}-\d{2})/i);
      if (!m && !fm.veri.tur) continue; // proje kartı değil (dizin, aile indeksi)
      const tarih = (m ? m[1] : fm.veri.tarih) ?? '';
      const gun = gunFarki(tarih);
      if (gun !== null && gun > TAZE_KART) {
        uyarilar.push(
          `${gorece(yol)}: kart ${gun} gündür gözden geçirilmemiş (son: ${tarih}) — incelemeden güncel sayma`,
        );
      }
    }
  }

  const envanter = join(projeDizini, 'tum-repolar.md');
  if (existsSync(envanter)) {
    try {
      const fm = frontMatter(oku(envanter));
      const gun = gunFarki(fm.veri.tarih ?? '') ?? mtimeGun(envanter);
      if (gun !== null && gun > TAZE_ENVANTER) {
        uyarilar.push(
          `projeler/tum-repolar.md: envanter ${gun} gündür güncellenmemiş (${fm.veri.tarih || 'tarih yok'})`,
        );
      }
    } catch {
      uyarilar.push('projeler/tum-repolar.md: okunamadı — envanter tazeliği denetlenemedi');
    }
  }

  // Boyut bütçesi: DURUM.md ≤8 KB (aşarsa arşivle/sadeleştir).
  const durumYolu = join(KOK, 'DURUM.md');
  let boyut = durum?.bayt;
  if (boyut === undefined) {
    try {
      boyut = statSync(durumYolu).size;
    } catch {
      /* dosya yoksa veya okunamadıysa boyut denetimi atlanır */
    }
  }
  if (boyut > DURUM_BUTCE_BAYT) {
    uyarilar.push(
      `DURUM.md ${boyut} bayt — ${DURUM_BUTCE_BAYT} bayt bütçesini aştı; \`arsivle\` veya sadeleştir`,
    );
  }
  return uyarilar;
}

/** Kaynağın son Git commit tarihi; izlenmiyorsa/repoda yoksa dosya mtime tarihi. */
function dosyaTarihi(rel) {
  const g = git(['log', '-1', '--format=%cs', '--', rel]);
  const degisik = git(['diff', '--quiet', '--', rel]);
  const sahnelenen = git(['diff', '--cached', '--quiet', '--', rel]);
  if (g.ok && degisik.ok && sahnelenen.ok && /^\d{4}-\d{2}-\d{2}$/.test(g.cikti)) return g.cikti;
  try {
    const d = new Date(statSync(join(KOK, rel)).mtimeMs);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  } catch {
    return '';
  }
}

/** Kod çitleri ve satır içi kodu çıkarır; örnek wikilinkler bağlantı sanılmasın. */
function kodBloklariniTemizle(metin) {
  const cikti = [];
  let cit = '';
  for (const satir of metin.split(/\r?\n/)) {
    const kirp = satir.trim();
    if (cit) {
      const kap = kirp.match(/^(`{3,}|~{3,})[ \t]*$/);
      if (kap && kap[1][0] === cit[0] && kap[1].length >= cit.length) cit = '';
      continue;
    }
    const ac = satir.match(/^\s*(`{3,}|~{3,})/);
    if (ac) {
      cit = ac[1];
      continue;
    }
    cikti.push(satir.replace(/`+[^`\n]*`+/g, ''));
  }
  return cikti.join('\n');
}

/** Depodaki tüm dosya adlarını küçük harfle toplar; ek/gömme hedefleri için. */
function tumDosyaAdlari() {
  const adlar = new Set();
  const gez = (dizin) => {
    for (const girdi of readdirSync(dizin, { withFileTypes: true })) {
      if (girdi.isDirectory()) {
        if (!ATLA.has(girdi.name)) gez(join(dizin, girdi.name));
      } else if (girdi.isFile()) {
        adlar.add(girdi.name.toLowerCase());
      }
    }
  };
  gez(KOK);
  return adlar;
}

/** Obsidian wikilink hedefini çözer: aynı klasör, kök veya dosya adı (md/ek). */
function wikilinkCozulur(hedef, yol, mdAdlari, dosyaAdlari) {
  let h = String(hedef).replace(/\\\|/g, '|').split('|')[0].split('#')[0].trim();
  if (!h) return true; // [[#başlık]] aynı dosya
  if (/^(https?:|mailto:)/i.test(h)) return true;
  h = h.replaceAll('\\', '/');
  if (h.includes('/')) {
    for (const kok of [dirname(yol), KOK]) {
      const aday = resolve(kok, h);
      if (existsSync(aday) || existsSync(aday + '.md')) return true;
    }
    return false;
  }
  const ad = h.replace(/\.md$/i, '').toLowerCase();
  return mdAdlari.has(ad) || dosyaAdlari.has(h.toLowerCase());
}

function dogrula(sessiz = false, durum = null, notDegisiklikleri = new Map()) {
  const hatalar = [];
  const uyarilar = [];
  const dosyalar = mdDosyalar(KOK).filter((y) => !gorece(y).startsWith('sablonlar/'));
  if (durum && !dosyalar.includes(durum.dosya)) dosyalar.push(durum.dosya);
  const bilinenOturumlar = new Set(oturumDosyalari(true).map((d) => d.dosya));
  const mdAdlari = new Set(mdDosyalar(KOK).map((y) => basename(y).replace(/\.md$/i, '').toLowerCase()));
  if (durum) mdAdlari.add(basename(durum.dosya, '.md').toLowerCase());
  const dosyaAdlari = tumDosyaAdlari();

  for (const yol of dosyalar) {
    const rel = gorece(yol);
    let metin;
    try {
      metin = yol === durum?.dosya ? durum.metin : notDegisiklikleri.get(rel)?.yeniMetin ?? oku(yol);
    } catch (e) {
      // kilitli/izin yok: komutu çökertme, denetlenemedi diye uyar
      uyarilar.push(`${rel}: okunamadı (${kisalt(e.message, 100)}) — denetlenemedi`);
      continue;
    }

    // sır taraması
    for (const [desen, ad] of SIR_DESENLERI) {
      if (desen.test(metin)) hatalar.push(`${rel}: olası sır (${ad}) — repoya yazılmamalı`);
    }

    // merge conflict artığı: commit'lenmemeli
    if (/^<{7} /m.test(metin) && /^>{7} /m.test(metin)) {
      hatalar.push(`${rel}: merge conflict işareti (<<<<<<< / >>>>>>>) — çakışmayı çöz`);
    }

    // front matter
    const fm = frontMatter(metin);
    if (fm.hata) hatalar.push(`${rel}: ${fm.hata}`);

    // oturum kayıtları (aktif + arşiv aynı kurallara tabidir)
    if (rel.startsWith('kayitlar/oturumlar/') || rel.startsWith('kayitlar/arsiv/')) {
      const ad = basename(yol);
      if (!/^\d{4}-\d{2}-\d{2}-\d{4}-[a-z0-9-]+\.md$/.test(ad)) {
        hatalar.push(`${rel}: dosya adı YYYY-MM-DD-HHMM-<repo>-<arac>.md olmalı`);
      }
      if (!fm.var) uyarilar.push(`${rel}: front matter yok (şablonu kullan)`);
      for (const alan of GEREKLI_OTURUM) {
        const v = fm.veri[alan];
        if (typeof v !== 'string' || !v.trim()) uyarilar.push(`${rel}: '${alan}' eksik`);
      }
      if (fm.veri.durum === 'devam' && !String(fm.veri.sonraki_adim ?? '').trim()) {
        uyarilar.push(`${rel}: açık oturum için 'sonraki_adim' eksik`);
      }
      if (fm.veri.tarih && fm.veri.tarih !== ad.slice(0, 10)) {
        hatalar.push(`${rel}: tarih (${fm.veri.tarih}) dosya adıyla uyuşmuyor`);
      }
      if (fm.veri.durum && !['devam', 'tamam', 'birakildi'].includes(oturumDurumu(fm.veri.durum))) {
        uyarilar.push(`${rel}: durum '${fm.veri.durum}' tanınmıyor (devam|tamam|birakildi)`);
      }

      // ---- Faz 3.1: kanıt alanları (kaynaklar + sonuc) ----
      const kaynaklar = fm.veri.kaynaklar;
      const sonuc = String(fm.veri.sonuc ?? '').trim();
      const tarihKayit = String(fm.veri.tarih ?? ad.slice(0, 10));
      const yeniKayit = tarihKayit >= KAYNAK_SONUC_TARIHI;
      if (kaynaklar !== undefined && kaynaklar !== '' && !Array.isArray(kaynaklar)) {
        uyarilar.push(`${rel}: kaynaklar dizi olmalı — [yol, ...]`);
      } else if (Array.isArray(kaynaklar)) {
        for (const ham of kaynaklar) {
          const k = String(ham ?? '').trim();
          if (!k) {
            uyarilar.push(`${rel}: kaynaklar içinde boş yol`);
            continue;
          }
          if (/^([a-zA-Z]:[\\/]|\\\\|\/|~[\\/])/.test(k)) {
            uyarilar.push(`${rel}: kaynak mutlak yol (taşınmaz) — repo göreli yaz: ${k}`);
            continue;
          }
          const normal = k.replaceAll('\\', '/');
          if (normal.split('/').includes('..')) {
            uyarilar.push(`${rel}: kaynak repo dışına çıkıyor: ${k}`);
            continue;
          }
          // Planlanan DURUM henüz diskte bulunmayabilir.
          if (durum && resolve(KOK, normal) === durum.dosya && !existsSync(durum.dosya)) continue;
          // repoYolu: var mı, dosya mı, symlink/junction ile repo dışına taşıyor mu?
          try {
            repoYolu(normal, 'kaynak');
          } catch (e) {
            uyarilar.push(`${rel}: ${e.message}`);
          }
        }
      }
      if (yeniKayit) {
        if (kaynaklar === undefined || kaynaklar === '') {
          uyarilar.push(`${rel}: 'kaynaklar' eksik — bu oturumda okunan/değişen dosyalar (boşsa [])`);
        }
        if (!sonuc) {
          uyarilar.push(`${rel}: 'sonuc' eksik — 1–2 cümle: ne çıktı`);
        }
      }
      // ---- Faz 7: `kapatir` (eski açık adımı kapatan oturum) ----
      const kapatir = fm.veri.kapatir;
      if (kapatir !== undefined && kapatir !== '' && !Array.isArray(kapatir)) {
        uyarilar.push(`${rel}: kapatir dizi olmalı — [eski-dosya.md, ...]`);
      } else if (Array.isArray(kapatir)) {
        for (const ham of kapatir) {
          const ad = basename(String(ham ?? '').trim());
          if (!ad) {
            uyarilar.push(`${rel}: kapatir içinde boş dosya adı`);
            continue;
          }
          if (ad === basename(yol)) uyarilar.push(`${rel}: kapatir kendini gösteriyor`);
          else if (!bilinenOturumlar.has(ad)) uyarilar.push(`${rel}: kapatir hedefi bulunamadı: ${ad}`);
        }
      }
      const gunKayit = gunFarki(tarihKayit);
      if (gunKayit !== null && gunKayit < 0) {
        uyarilar.push(`${rel}: tarih gelecekte (${tarihKayit})`);
      }
    }

    // wiki konu sayfaları: kaynaklar + güncelleme tarihi
    if (rel.startsWith('kayitlar/wiki/konular/')) {
      const kaynaklar = fm.veri.kaynaklar;
      const guncelleme = String(fm.veri.guncelleme ?? '').trim();
      if (fm.veri.guncelleme !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(guncelleme)) {
        uyarilar.push(`${rel}: guncelleme YYYY-MM-DD olmalı`);
      }
      if (kaynaklar !== undefined && kaynaklar !== '' && !Array.isArray(kaynaklar)) {
        uyarilar.push(`${rel}: kaynaklar dizi olmalı — [yol, ...]`);
      } else if (Array.isArray(kaynaklar)) {
        for (const ham of kaynaklar) {
          const k = String(ham ?? '').trim();
          if (!k) {
            uyarilar.push(`${rel}: kaynaklar içinde boş yol`);
            continue;
          }
          if (/^([a-zA-Z]:[\\/]|\\\\|\/|~[\\/])/.test(k)) {
            uyarilar.push(`${rel}: kaynak mutlak yol (taşınmaz) — repo göreli yaz: ${k}`);
            continue;
          }
          const normal = k.replaceAll('\\', '/');
          if (normal.split('/').includes('..')) {
            uyarilar.push(`${rel}: kaynak repo dışına çıkıyor: ${k}`);
            continue;
          }
          try {
            repoYolu(normal, 'kaynak');
          } catch (e) {
            uyarilar.push(`${rel}: ${e.message}`);
            continue;
          }
          if (/^\d{4}-\d{2}-\d{2}$/.test(guncelleme)) {
            const son = dosyaTarihi(normal);
            if (son && son > guncelleme) {
              uyarilar.push(
                `${rel}: wiki kaynağı ${normal} ${son} tarihinde değişti (güncelleme: ${guncelleme}) — konuyu gözden geçir`,
              );
            }
          }
        }
      }
    }

    // markdown bağlantıları
    const linkler = [...metin.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
    for (const l of linkler) {
      if (/^(https?:|mailto:|#|\/)/.test(l)) continue;
      const temiz = l.split('#')[0];
      if (!temiz) continue;
      const hedef = resolve(dirname(yol), temiz);
      if (temiz.includes('*') || temiz.endsWith('/')) continue;
      if (hedef !== durum?.dosya && hedef + '.md' !== durum?.dosya
        && !existsSync(hedef) && !existsSync(hedef + '.md')) {
        uyarilar.push(`${rel}: kırık bağlantı → ${l}`);
      }
    }

    // Obsidian wikilinkleri (kod çitleri/satır içi kod hariç)
    if (metin.includes('[[')) {
      const temizMetin = kodBloklariniTemizle(metin);
      for (const m of temizMetin.matchAll(/!?\[\[([^\]\n]+?)\]\]/g)) {
        const ham = m[1].trim();
        if (!wikilinkCozulur(ham, yol, mdAdlari, dosyaAdlari)) {
          uyarilar.push(`${rel}: kırık bağlantı → [[${ham}]]`);
        }
      }
    }

    // ---- karar geçerliliği: `yerine_gecer` hedefleri ----
    if (rel.startsWith('kararlar/')) {
      const yg = fm.veri.yerine_gecer;
      if (yg !== undefined && yg !== '' && typeof yg !== 'string' && !Array.isArray(yg)) {
        uyarilar.push(`${rel}: yerine_gecer dosya adı veya dizi olmalı — [eski-karar.md]`);
      } else {
        for (const ham of etiketDizisi(yg)) {
          const ad = basename(String(ham).trim());
          if (!ad) {
            uyarilar.push(`${rel}: yerine_gecer içinde boş dosya adı`);
            continue;
          }
          if (ad === basename(yol)) uyarilar.push(`${rel}: yerine_gecer kendini gösteriyor`);
          else if (!existsSync(join(KOK, 'kararlar', ad))) {
            uyarilar.push(`${rel}: yerine_gecer hedefi bulunamadı: ${ad}`);
          }
        }
      }
    }
  }

  // ---- tazelik denetimi (Faz 0.1) ----
  uyarilar.push(...tazelikUyarilari(durum));

  const tekil = (a) => [...new Set(a)];
  const rapor = { hatalar: tekil(hatalar), uyarilar: tekil(uyarilar) };
  if (!sessiz) {
    console.log(`\nDenetim: ${dosyalar.length} markdown dosyası`);
    if (!rapor.hatalar.length) console.log('  ✓ hata yok');
    for (const h of rapor.hatalar) console.log('  ✖ ' + h);
    if (!rapor.uyarilar.length) console.log('  ! uyarı yok');
    for (const u of rapor.uyarilar.slice(0, 40)) console.log('  ! ' + u);
    if (rapor.uyarilar.length > 40) console.log(`  ! … +${rapor.uyarilar.length - 40} uyarı`);
  }
  return rapor;
}

// ---------- recap ve kontrol (Faz 3.2–3.3) ----------
// Sözleşme: ikisi de salt okunur — model çağırmaz, dosya yazmaz, kilit almaz.

const RECAP_GUN = 7;
const ARSIV_GUN = 30;
const KONTROL_DEVAM_GUN = 7; // günden uzun süre dokunulmayan "devam" işi

/** Bugünden n gün önceki YYYY-MM-DD (deterministik, yerel saat). */
function tarihEksi(gun) {
  const d = new Date();
  d.setDate(d.getDate() - gun);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Markdown işaretlerini sadeleştirir (fallback özetlerde kullanılır). */
function temizMetin(s) {
  return String(s ?? '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*[#>]+\s*/, '') // baştaki başlık/alıntı işaretleri
    .replace(/\s+/g, ' ')
    .trim();
}

/** Gövdeden bir bölümün ilk maddesini (çok satırlıysa tamamını) çıkarır. */
function ilkMadde(govde, basliklar = ['Ne yapıldı', 'What changed']) {
  const hedefler = basliklar.map(trKucuk);
  const satirlar = String(govde ?? '').split(/\r?\n/);
  let icinde = false;
  let toplama = null;
  for (const satir of satirlar) {
    const m = satir.match(/^##\s+(.+?)\s*$/);
    if (m) {
      if (toplama) break;
      icinde = hedefler.includes(trKucuk(m[1]));
      continue;
    }
    if (!icinde) continue;
    const madde = satir.match(/^\s*[-*]\s+(.+)$/);
    if (madde) {
      if (toplama) break; // ilk madde bitti, ikinciye geçme
      toplama = [madde[1]];
      continue;
    }
    if (toplama) {
      if (!satir.trim() || /^#/.test(satir)) break; // paragraf/bölüm bitti
      toplama.push(satir.trim());
      continue;
    }
    if (satir.trim()) return duz(temizMetin(satir), 240);
  }
  return duz(temizMetin((toplama ?? []).join(' ')), 240);
}

/**
 * `recap --gun N [--proje <ad>]`: son N günün kaynaklı iş sonuçları, yeniden
 * eskiye. `sonuc` yoksa eski kayıtlarda "Ne yapıldı" ilk maddesi kullanılır.
 * `gizli: true` kayıtlarda tarih/saat/repo/araç/durum basılır; başlık, sonuç,
 * kaynaklar ve sonraki adım gizlenir. Salt okunur, deterministik (aynı gün).
 */
function recap(gun = RECAP_GUN, projeAdi = '') {
  const oturumlar = oturumlariOku(true);
  const kart = projeAdi ? projeKartiBul(projeAdi) : null;
  const aranan = trKucuk(kart ? kart.ad : projeAdi);
  const eslesir = (o) => {
    if (!aranan) return true;
    return [...o.repolar, ...o.projeler]
      .map(trKucuk)
      .some((y) => y === aranan || y.includes(aranan) || aranan.includes(y));
  };
  const secili = oturumlar.filter((o) => {
    const g = gunFarki(o.tarih);
    return g !== null && g >= 0 && g < gun && eslesir(o);
  });

  const kartYok = Boolean(projeAdi) && !kart;
  const L = [];
  L.push(`# recap — son ${gun} gün (${tarihEksi(gun - 1)} → ${bugun()})`);
  if (projeAdi) L.push(`Proje: ${kart ? kart.baslik : projeAdi}${kartYok ? ' (kart bulunamadı)' : ''}`);
  L.push('');
  if (!secili.length) {
    L.push('_Bu aralıkta oturum kaydı yok._');
    console.log(L.join('\n'));
    if (kartYok) process.exitCode = 2;
    return;
  }

  let kaynakSayi = 0;
  let gizliSayi = 0;
  for (const o of secili) {
    const yer = o.repolar[0] ?? o.projeler[0] ?? '—';
    const bas = `## ${o.tarih} ${o.saat} · ${yer} · ${o.arac || '—'} · ${o.durum || '—'}`;
    if (o.gizli) {
      gizliSayi++;
      L.push(bas + ' · gizli kayıt (detay gizlendi)');
      L.push('');
      continue;
    }
    L.push(bas);
    const sonuc = String(o.sonuc ?? '').trim() || ilkMadde(o.govde);
    if (sonuc) L.push(`- **Sonuç:** ${duz(sonuc, 240)}`);
    if (o.kaynaklar.length) {
      kaynakSayi += o.kaynaklar.length;
      L.push(`- **Kaynaklar (${o.kaynaklar.length}):** ${o.kaynaklar.map((k) => kisalt(k, 70)).join(', ')}`);
    }
    if (o.sonraki_adim) L.push(`- **Sonraki adım:** ${duz(o.sonraki_adim, 180)}`);
    L.push('');
  }
  L.push(
    `_Toplam ${secili.length} oturum · ${gizliSayi} gizli · ${kaynakSayi} kaynak dosyası referansı. ` +
      `Salt okunur; hiçbir dosya yazılmadı._`,
  );
  console.log(L.join('\n'));
  if (kartYok) process.exitCode = 2;
}

function kontrol() {
  const bolumler = [];

  // 1) Tazelik
  bolumler.push({
    baslik: 'Tazelik — kart/envanter',
    satirlar: tazelikUyarilari(),
  });

  // 2) 7+ gündür dokunulmayan "devam" işleri (gizli kayıtların detayı maskelenir)
  const devam = oturumlariOku(true).filter((o) => o.durum === 'devam' && !o.kapandi);
  const eskiAdimlar = adimGruplari(devam)
    .map((g) => ({ ...g, gun: gunFarki(g.tarih) }))
    .filter((g) => g.gun !== null && g.gun >= KONTROL_DEVAM_GUN)
    .sort((a, b) => (b.gun ?? 0) - (a.gun ?? 0) || a.yer.localeCompare(b.yer, 'tr'));
  bolumler.push({
    baslik: `${KONTROL_DEVAM_GUN}+ gündür dokunulmayan açık işler`,
    satirlar: eskiAdimlar.map((g) => {
      const ek = ` · ${g.tarih} (${g.gun} gün)${g.arsiv ? ' · arşiv' : ''}`;
      if (g.gizli) return `gizli açık iş — detay gizlendi${ek}`;
      const yer = g.yer && g.yer !== '—' ? `\`${g.yer}\` ` : '';
      return `${yer}${kisalt(g.metin, 90)}${ek}`;
    }),
  });

  // 3) Front matter'sız proje kartları
  const fmSatirlar = [];
  const projeDizini = join(KOK, 'projeler');
  if (existsSync(projeDizini)) {
    for (const ad of readdirSync(projeDizini).filter((f) => f.endsWith('.md')).sort()) {
      if (ad === 'dizin.md') continue; // pointer dosyası, kart değil
      let fm;
      try {
        fm = frontMatter(oku(join(projeDizini, ad)));
      } catch {
        fmSatirlar.push(`projeler/${ad} — okunamadı`);
        continue;
      }
      if (!fm.var) fmSatirlar.push(`projeler/${ad} — front matter yok (şablonu kullan)`);
    }
  }
  bolumler.push({ baslik: "Front matter'sız proje kartları", satirlar: fmSatirlar });

  const gelenSatirlar = [];
  const gelenDizini = GELEN_DIZIN;
  let yakalamaSayi = 0;
  if (existsSync(gelenDizini)) {
    for (const ad of readdirSync(gelenDizini).sort()) {
      if (ad === 'README.md' || ad.startsWith('.') || ad === 'islenmis') continue;
      let dizinMi = false;
      let dosyaMi = false;
      try {
        const st = statSync(join(gelenDizini, ad));
        dizinMi = st.isDirectory();
        dosyaMi = st.isFile();
      } catch {
        continue;
      }
      if (dosyaMi) yakalamaSayi++;
      gelenSatirlar.push(`gelen/${ad}${dizinMi ? '/' : ''}`);
    }
  }
  bolumler.push({
    baslik: 'gelen/ yakalamaları (bilgi)',
    satirlar: gelenSatirlar,
    bilgi: true,
    ipucu: yakalamaSayi > 0,
  });

  // Yedek kapsamı ve tanı (bilgi)
  const tani = [];
  if (depoVarMi()) {
    const son = git(['log', '-1', '--format=%h %cs']);
    const uzak = git(['remote']);
    const izlenen = git(['ls-files']);
    const izlenenSayi = izlenen.ok ? izlenen.cikti.split(/\r?\n/).filter(Boolean).length : 0;
    const uzaklar = uzak.ok && uzak.cikti ? uzak.cikti.split(/\r?\n/).filter(Boolean).join(', ') : 'yok (özel uzak depo ekle)';
    tani.push(
      `Git: yerel depo var · son commit ${son.ok && son.cikti ? son.cikti : '—'} · izlenen ${izlenenSayi} dosya · uzak ${uzaklar}`,
    );
  } else {
    tani.push('Git: depo yok · kayıtlar yedeklenmiyor (git init + özel uzak depo öner)');
  }
  tani.push('Git dışı yerel alanlar: .calisma/ (indeks, yedek, kilit), gelen/ (ham yakalama), .obsidian/ (varsa yerel ayar)');
  try {
    if (!existsSync(INDEKS_YOLU)) {
      tani.push('Arama indeksi: henüz kurulmadı (ilk `ara` kurar)');
    } else {
      const st = statSync(INDEKS_YOLU);
      const d = new Date(st.mtimeMs);
      const p = (n) => String(n).padStart(2, '0');
      const ek = `${Math.max(1, Math.round(st.size / 1024))} KB · ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
      let idx = null;
      try {
        idx = JSON.parse(oku(INDEKS_YOLU));
      } catch {
        idx = null;
      }
      if (!idx || typeof idx !== 'object') {
        tani.push(`Arama indeksi: okunamadı (bozuk dosya; sonraki \`ara\` yeniden kurar) · ${ek}`);
      } else if (idx.surum !== INDEKS_SURUM) {
        tani.push(`Arama indeksi: eski sürüm (${idx.surum ?? '?'}) — sonraki \`ara\` yeniden kurar · ${ek}`);
      } else {
        const belge = Object.keys(idx.belgeler ?? {}).length;
        tani.push(`Arama indeksi: ${belge} belge · ${ek}${idx.guncelleme ? ` · güncelleme ${idx.guncelleme}` : ''}`);
      }
    }
  } catch {
    tani.push('Arama indeksi: okunamadı');
  }
  bolumler.push({ baslik: 'Yedek kapsamı ve tanı (bilgi)', satirlar: tani, bilgi: true });

  const say = (b) => b.satirlar.length;
  const bulgu = bolumler.filter((b) => !b.bilgi).reduce((n, b) => n + say(b), 0);
  const bilgi = bolumler.filter((b) => b.bilgi).reduce((n, b) => n + say(b), 0);
  const L = [];
  L.push(`# kontrol — ${simdi()} (salt okunur; dosya yazmaz)`);
  L.push('');
  bolumler.forEach((b, i) => {
    L.push(`## ${i + 1}) ${b.baslik}`);
    if (!b.satirlar.length) L.push('- ✓ sorun yok');
    else for (const s of b.satirlar.slice(0, 25)) L.push(`- ${s}`);
    if (b.satirlar.length > 25) L.push(`- … +${b.satirlar.length - 25} kayıt daha`);
    if (b.ipucu) {
      L.push('- _(yakalamayı işleyince `yakala --islenmis <dosya>`; bilgi satırı çıkış kodunu etkilemez)_');
    }
    L.push('');
  });
  L.push(
    bulgu
      ? `Özet: **${bulgu} bulgu**${bilgi ? ` · ${bilgi} bilgi` : ''} (commit engellenmez; düzeltmek için ilgili kart/envanter'ı yenile).`
      : `Özet: **bulgu yok**${bilgi ? ` · ${bilgi} bilgi` : ''} — hafıza taze görünüyor.`,
  );
  console.log(L.join('\n'));
  if (bulgu) process.exitCode = 2;
}

// ---------- yakalama (Faz 5.1): url / dosya / metin → gelen/ kartı ----------

/** Slug: Türkçe karakterleri ASCII'ye indirir, boşlukları `-` yapar. */
function slugla(metin) {
  const harf = {
    ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u',
    Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u',
  };
  return (
    String(metin ?? '')
      .replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => harf[c])
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'yakalama'
  );
}

/** Kaba HTML → düz metin (script/style atılır, blok etiketleri satır olur). */
function htmlMetne(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

/** İlk 4 KB'de NUL baytı varsa ikili veri say. */
function ikiliMi(tampon) {
  const n = Math.min(tampon.length, 4096);
  for (let i = 0; i < n; i++) if (tampon[i] === 0) return true;
  return false;
}

/** Metni bayt sınırında, çok baytlı karakteri bölmeden kırpar. */
function baytKirp(metin, sinirBayt) {
  const t = String(metin ?? '');
  const tampon = Buffer.from(t, 'utf8');
  if (tampon.length <= sinirBayt) return { metin: t, kirpildi: false };
  return {
    metin: tampon.subarray(0, sinirBayt).toString('utf8').replace(/\uFFFD+$/, ''),
    kirpildi: true,
  };
}

/** Loopback/özel ağ adresi mi? (kazara SSRF/lokal sızıntı koruması). */
function ozelAdresMi(host) {
  const h = String(host ?? '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0') return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 127 || a === 10 || a === 0 || (a === 169 && b === 254)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/** Yanıt gövdesini en fazla `sinirBayt` okuyup UTF-8 metne çevirir (bellek korumalı). */
async function govdeOkuSinirli(yanit, sinirBayt) {
  if (!yanit.body) return { metin: '', kirpildi: false, ikili: false };
  const okuyucu = yanit.body.getReader();
  const parcalar = [];
  let toplam = 0;
  let kirpildi = false;
  try {
    for (;;) {
      const { done, value } = await okuyucu.read();
      if (done) break;
      if (toplam + value.length > sinirBayt) {
        parcalar.push(value.subarray(0, sinirBayt - toplam));
        toplam = sinirBayt;
        kirpildi = true;
        break;
      }
      parcalar.push(value);
      toplam += value.length;
    }
  } finally {
    try {
      await okuyucu.cancel();
    } catch {
      /* iptal hatası yok say */
    }
  }
  const tampon = Buffer.concat(parcalar.map((p) => Buffer.from(p)));
  if (ikiliMi(tampon)) return { metin: '', kirpildi, ikili: true };
  return { metin: tampon.toString('utf8'), kirpildi, ikili: false };
}

/** Dosya tamponunu metne çevirir; UTF-8 değilse latin1'e düşer ve uyarır. */
function kodlamaCoz(tampon) {
  if (ikiliMi(tampon)) return { metin: '', ikili: true };
  try {
    return { metin: new TextDecoder('utf-8', { fatal: true }).decode(tampon) };
  } catch {
    console.error('! Dosya UTF-8 değil; latin1 olarak okundu (içerik bozuk görünebilir)');
    return { metin: tampon.toString('latin1'), latin1: true };
  }
}

/** Argümanı dosya yolu olarak dener: önce çalışma dizini, sonra repo kökü. */
function yolAdaylari(hedef) {
  const adaylar = [];
  const ekle = (p) => {
    if (p && !adaylar.includes(p)) adaylar.push(p);
  };
  try {
    ekle(resolve(process.cwd(), hedef));
  } catch {
    /* geçersiz cwd yolu */
  }
  try {
    ekle(resolve(KOK, hedef));
  } catch {
    /* geçersiz kök yolu */
  }
  return adaylar;
}

/** Argüman yol gibi mi görünüyor? (bulunamazsa metne düşmek yerine hata vermek için) */
function yolGibiMi(hedef) {
  return (
    /[\\/]/.test(hedef) ||
    /\.(md|markdown|txt|json|jsonl|js|mjs|ts|tsx|html?|css|ya?ml|toml|csv|pdf|docx?|xlsx?|png|jpe?g|gif|svg|mp3|wav|flac)$/i.test(
      hedef,
    )
  );
}

/** Günün HHMM'si (aynı gün çakışma eki için). */
function saatDk() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * `yakala <url|dosya|metin> [--baslik "..."] [--proje <ad>] [--ozel-izin]`
 * Ham içeriği `gelen/YYYY-MM-DD-<slug>.md` kartına yazar (git dışı).
 * `--islenmis <dosya>`: işlenen kartı `gelen/islenmis/` altına taşır.
 */
async function yakala(hedef, { baslik = '', proje = '', islenmis = '', ozelIzin = false } = {}) {
  // --- işlendi olarak taşıma ---
  if (islenmis) {
    let kaynak;
    try {
      kaynak = repoYolu(islenmis, 'yakalama kartı');
    } catch (e) {
      console.error(`✖ ${e.message}`);
      process.exitCode = 2;
      return;
    }
    const k = process.platform === 'win32' ? (s) => s.toLowerCase() : (s) => s;
    // Yalnız gelen/ KÖKÜNDEKİ gerçek yakalama kartları taşınır.
    if (k(dirname(kaynak)) !== k(GELEN_DIZIN)) {
      console.error('✖ Yalnız gelen/ kökündeki (henüz işlenmemiş) kart taşınabilir.');
      process.exitCode = 2;
      return;
    }
    let kart = '';
    try {
      kart = oku(kaynak);
    } catch (e) {
      console.error(`✖ Kart okunamadı: ${kisalt(e.message, 140)}`);
      process.exitCode = 1;
      return;
    }
    if (
      basename(kaynak).toLowerCase() === 'readme.md' ||
      !/^# YAKALAMA:/m.test(kart.slice(0, 500))
    ) {
      console.error('✖ Bu dosya bir yakalama kartı değil (başlık `# YAKALAMA:` yok).');
      process.exitCode = 2;
      return;
    }
    mkdirSync(GELEN_ISLENMIS, { recursive: true });
    let hedefYol = join(GELEN_ISLENMIS, basename(kaynak));
    let i = 2;
    while (existsSync(hedefYol)) {
      hedefYol = join(GELEN_ISLENMIS, `${basename(kaynak, '.md')}-${saatDk()}-${i}.md`);
      i++;
    }
    try {
      renameSync(kaynak, hedefYol);
      console.log(`✓ İşlendi olarak taşındı: ${gorece(hedefYol)}`);
    } catch (e) {
      console.error(`✖ Taşınamadı: ${kisalt(e.message, 160)}`);
      process.exitCode = 1;
    }
    return;
  }

  if (!hedef) {
    console.error(
      'Kullanım: node araclar/aklimda.mjs --hafiza <dizin> yakala <url|dosya|metin> [--baslik "..."] [--proje <ad>]\n' +
        '         node araclar/aklimda.mjs --hafiza <dizin> yakala --islenmis gelen/<kart>.md',
    );
    process.exitCode = 2;
    return;
  }

  let tur = 'metin';
  let kaynak = 'metin';
  let icerik = '';
  let varsayilanBaslik = '';
  let urlBasarisiz = false;
  let notlar = [];

  if (/^https?:\/\//i.test(hedef)) {
    tur = 'url';
    let url;
    try {
      url = new URL(hedef);
    } catch {
      console.error(`✖ Geçersiz URL: ${hedef}`);
      process.exitCode = 2;
      return;
    }
    // Sorgu/fragment kayda alınmaz (token/sır sızmasın); kullanıcıya not düşülür.
    kaynak = `${url.origin}${url.pathname}`;
    if (url.search) notlar.push('sorgu parametreleri kayda alınmadı');
    if (url.hash) notlar.push('fragment kayda alınmadı');
    varsayilanBaslik = url.pathname.split('/').filter(Boolean).pop() || url.hostname;
    if (!ozelIzin && ozelAdresMi(url.hostname)) {
      console.error(
        `✖ Özel/loopback adres yakalanmaz (${url.hostname}); bilinçliyse --ozel-izin ekle.`,
      );
      process.exitCode = 2;
      return;
    }
    try {
      const yanit = await fetch(url.href, {
        headers: { 'User-Agent': 'aklimda-yakala/1.0' },
        signal: AbortSignal.timeout(15000),
        redirect: 'follow',
      });
      if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
      const sonUrl = new URL(yanit.url);
      if (!ozelIzin && ozelAdresMi(sonUrl.hostname)) {
        throw new Error(`özel ağa yönlendirildi (${sonUrl.hostname})`);
      }
      const g = await govdeOkuSinirli(yanit, 2 * 1024 * 1024);
      if (g.ikili) {
        icerik = '(ikili yanıt — ham içerik alınmadı)';
      } else {
        const ham = g.metin;
        icerik = /<html|<!doctype/i.test(ham) ? htmlMetne(ham) : ham.trim();
        const baslikEtiketi = ham.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
        varsayilanBaslik = temizMetin(baslikEtiketi).slice(0, 200) || varsayilanBaslik;
        if (g.kirpildi) notlar.push('yanıt 2 MB sınırında kırpıldı');
      }
    } catch (e) {
      urlBasarisiz = true;
      console.error(`! URL getirilemedi: ${kisalt(e.message, 160)}`);
      icerik = `(getirilemedi: ${e.message})`;
      notlar.push('URL alınamadı');
      varsayilanBaslik = url.hostname;
    }
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(hedef) && !/^[a-zA-Z]:[\\/]/.test(hedef)) {
    console.error(`✖ Desteklenmeyen şema: ${hedef.split(':')[0]}: (yalnız http/https URL ya da dosya/metin)`);
    process.exitCode = 2;
    return;
  } else {
    // Dosya araması: önce cwd, sonra repo kökü.
    let aday = null;
    let st = null;
    for (const a of yolAdaylari(hedef)) {
      try {
        const s = statSync(a);
        aday = a;
        st = s;
        break;
      } catch {
        /* bu aday yok */
      }
    }
    if (aday && st.isDirectory()) {
      console.error(`✖ Dizin yakalanamaz: ${hedef} (tek dosya ya da metin ver)`);
      process.exitCode = 2;
      return;
    }
    if (aday && st.isFile()) {
      tur = 'dosya';
      try {
        const rel = gorece(realpathSync(aday));
        kaynak = rel.startsWith('..') || /^[a-zA-Z]:/.test(rel) ? realpathSync(aday) : rel;
      } catch {
        kaynak = aday;
      }
      if (st.size > 20 * 1024 * 1024) {
        console.error(`✖ Dosya çok büyük: ${st.size} bayt (sınır 20 MB) — parçalayıp yakala.`);
        process.exitCode = 2;
        return;
      }
      let tampon;
      try {
        tampon = readFileSync(aday);
      } catch (e) {
        console.error(`✖ Dosya okunamadı (kilit/izin): ${kisalt(e.message, 140)}`);
        process.exitCode = 1;
        return;
      }
      const { metin, ikili, latin1 } = kodlamaCoz(tampon);
      if (ikili) {
        icerik = `(ikili dosya: ${basename(aday)}, ${tampon.length} bayt — ham içerik alınmadı)`;
        notlar.push('ikili dosya: yalnız metadata');
      } else {
        icerik = metin;
        if (latin1) notlar.push('dosya UTF-8 değil, latin1 okundu');
      }
      varsayilanBaslik = basename(aday);
    } else if (yolGibiMi(hedef)) {
      console.error(
        `✖ Dosya bulunamadı: ${hedef}\n  Düz metin yakalamak için argümanda yol ayırıcı/uzantı kullanma ya da --baslik ver.`,
      );
      process.exitCode = 2;
      return;
    } else {
      icerik = hedef;
      varsayilanBaslik = hedef.slice(0, 60);
    }
  }

  const kirp = baytKirp(icerik, YAKALA_HAM_SINIR);
  icerik = kirp.metin;
  if (kirp.kirpildi) notlar.push(`içerik ${YAKALA_HAM_SINIR} baytta kırpıldı`);

  const temizle = (s, n) =>
    String(s ?? '')
      .replace(/[\p{Cc}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);
  const bas = temizle(baslik || varsayilanBaslik || 'yakalama', 200) || 'yakalama';
  const projeTemiz = temizle(proje, 60);
  const tarih = bugun();
  const slug = slugla(bas);

  const L = [];
  L.push(`# YAKALAMA: ${bas}`);
  L.push('');
  L.push(`- **Tarih:** ${simdi()}`);
  L.push(`- **Kaynak:** ${kaynak}`);
  L.push(`- **Tür:** ${tur}`);
  if (projeTemiz) L.push(`- **Proje:** ${projeTemiz}`);
  L.push(
    '- **Durum:** işlenmedi — özetle, ilgili proje/karar notuna bağla, sonra `node araclar/aklimda.mjs --hafiza <dizin> yakala --islenmis <dosya>`',
  );
  if (notlar.length) L.push(`- **Not:** ${notlar.join('; ')}`);
  L.push('');
  L.push('## Ham içerik');
  L.push('');
  const cit = icerik.includes('```') ? '````' : '```';
  L.push(cit);
  L.push(icerik);
  L.push(cit);
  if (kirp.kirpildi) L.push('');
  L.push('');
  const kart = L.join('\n');

  // Aynı gün/başlık çakışması: atomik `wx` ile 50 denemeye kadar
  mkdirSync(GELEN_DIZIN, { recursive: true });
  let dosya = '';
  for (let i = 0; i < 50; i++) {
    const ek = i === 0 ? '' : i === 1 ? `-${saatDk()}` : `-${saatDk()}-${i}`;
    const aday = join(GELEN_DIZIN, `${tarih}-${slug}${ek}.md`);
    try {
      writeFileSync(aday, kart, { encoding: 'utf8', flag: 'wx' });
      dosya = aday;
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') {
        console.error(`✖ Kart yazılamadı: ${kisalt(e.message, 160)}`);
        process.exitCode = 1;
        return;
      }
    }
  }
  if (!dosya) {
    console.error('✖ Kart adı çakışması çözülemedi (50 deneme).');
    process.exitCode = 1;
    return;
  }
  console.log(`✓ Yakalandı: ${gorece(dosya)} (${tur}, ${icerik.length} karakter)`);
  if (urlBasarisiz) {
    console.error('! URL alınamadı; kart yalnız hata notuyla oluşturuldu.');
    process.exitCode = 1;
  }
  console.log(
    '  İşle: içeriği özetle → ilgili proje/karar/konuşma notuna bağla → `node araclar/aklimda.mjs --hafiza <dizin> yakala --islenmis <dosya>`',
  );
}

// ---------- arşivleme (Faz 4.2) ----------

/** Göreli markdown/görsel bağlantılarını yeni dizine göre yeniden yazar. */
function linkleriYenidenYaz(metin, eskiDizin, yeniDizin) {
  return String(metin).replace(/(!?\[[^\]]*\]\()([^)\s]+)(\))/g, (tam, on, hedef, kapanis) => {
    if (/^(https?:|mailto:|#|\/)/.test(hedef)) return tam;
    const [yol, kesim] = hedef.split('#');
    if (!yol) return tam;
    const mutlak = resolve(eskiDizin, yol);
    if (!existsSync(mutlak)) return tam; // zaten kırık bağlantı: dokunma
    const yeni = relative(yeniDizin, mutlak).replaceAll('\\', '/');
    return `${on}${yeni}${kesim ? '#' + kesim : ''}${kapanis}`;
  });
}

/**
 * `gun` günden eski oturum kayıtlarını `kayitlar/arsiv/YYYY-MM/` altına kayıpsız
 * taşır (göreli bağlantılar yeni konuma göre yeniden yazılır). Varsayılan kuru
 * çalıştırmadır; `--uygula` taşır (kilitli). DURUM/context arşivi yalnız açık
 * işler için okur, recap/ara tümünü.
 */
function arsivle(gun = ARSIV_GUN, uygula = false) {
  const esik = tarihEksi(gun);
  const plan = [];
  let gecersiz = 0;
  for (const o of oturumlariOku().filter((x) => x.tarih < esik)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.tarih)) {
      console.error(`! ${o.dosya}: tarih biçimi geçersiz (${o.tarih}), atlandı`);
      gecersiz++;
      continue;
    }
    const ay = o.tarih.slice(0, 7);
    const hedefDizin = join(ARSIV_DIZIN, ay);
    plan.push({ o, hedefDizin, hedef: join(hedefDizin, o.dosya) });
  }
  if (!plan.length) {
    console.log(
      `# arşivle — ${gun}+ gün eski oturum yok (eşik: ${esik}).` +
        (gecersiz ? ` ${gecersiz} geçersiz tarih atlandı.` : ''),
    );
    if (gecersiz) process.exitCode = 2;
    return;
  }
  const L = [];
  L.push(`# arşivle — eşik ${esik} (${gun}+ gün) · ${plan.length} kayıt`);
  L.push('');
  for (const { o, hedefDizin } of plan) {
    L.push(`- ${o.dosya} → kayitlar/arsiv/${relative(ARSIV_DIZIN, hedefDizin).replaceAll('\\', '/')}/${o.dosya}`);
  }
  L.push('');
  if (!uygula) {
    L.push(`_Kuru çalıştırma; hiçbir dosya taşınmadı. Uygulamak için: arsivle --gun ${gun} --uygula_`);
    console.log(L.join('\n'));
    if (gecersiz) process.exitCode = 2;
    return;
  }
  let tasinan = 0;
  let atlanan = 0;
  let hatali = 0;
  let linkDuzeltilen = 0;
  for (const { o, hedefDizin, hedef } of plan) {
    if (existsSync(hedef)) {
      console.error(`! ${o.dosya}: arşivde zaten var, atlandı`);
      atlanan++;
      continue;
    }
    let gecici = null;
    try {
      mkdirSync(hedefDizin, { recursive: true });
      const icerik = oku(o.yol);
      const yeniIcerik = linkleriYenidenYaz(icerik, dirname(o.yol), hedefDizin);
      if (yeniIcerik === icerik) {
        renameSync(o.yol, hedef); // aynı birim içinde kayıpsız taşıma
      } else {
        gecici = `${hedef}.aklimda-tmp-${process.pid}-${Date.now()}`;
        writeFileSync(gecici, yeniIcerik, 'utf8');
        renameSync(gecici, hedef);
        gecici = null;
        unlinkSync(o.yol);
        linkDuzeltilen++;
      }
      tasinan++;
    } catch (e) {
      if (gecici) {
        try {
          unlinkSync(gecici);
        } catch {
          /* geçici dosya kalmadıysa sorun değil */
        }
      }
      console.error(`! ${o.dosya} taşınamadı: ${kisalt(e.message, 160)}`);
      hatali++;
    }
  }
  const simge = hatali || atlanan || gecersiz ? '!' : '✓';
  L.push(
    `${simge} ${tasinan}/${plan.length} kayıt taşındı` +
      (linkDuzeltilen ? ` (${linkDuzeltilen} dosyada göreli bağlantı yeniden yazıldı)` : '') +
      (atlanan ? ` · ${atlanan} arşivde zaten var` : '') +
      (hatali ? ` · ${hatali} hata` : '') +
      '.',
  );
  L.push(`Açık işler DURUM/context'te görünmeye devam eder.`);
  console.log(L.join('\n'));
  if (hatali || atlanan || gecersiz) process.exitCode = hatali ? 1 : 2;
}

// ---------- arama (Faz 4.1): JSON indeks + BM25 + Türkçe ek soyma ----------
// Sözleşme: `ara` `.calisma/indeks.json` (git dışı) üzerinden BM25 ile sıralar.
// İndeks mtime+boyut+sha256 ile artımlı; bozulur/eksik olursa kendini yeniden kurar.
// Çıktı deterministiktir (puan, sonra yol ile sıralanır).

const INDEKS_SURUM = 4; // tokenizer/ek tablosu veya front matter ayrıştırıcısı değişince artır → indeks kendini yeniden kurar
const INDEKS_YOLU = join(CALISMA, 'indeks.json');
const BM25_K1 = 1.5;
const BM25_B = 0.75;
const ARAMA_LIMIT = 10;

// Arama için anlamsız işlev sözcükleri (ek soymadan ÖNCE elenir).
const ARAMA_DURAKLI = new Set([
  've', 'bir', 'bu', 'şu', 'o', 'da', 'de', 'ki', 'mi', 'mı', 'mu', 'mü', 'ne', 'için', 'ile',
  'ama', 'fakat', 'veya', 'ya', 'yani', 'çok', 'daha', 'en', 'her', 'hem', 'gibi', 'kadar',
  'sonra', 'önce', 'olarak', 'olan', 'oldu', 'olur', 'ise', 'eğer', 'ancak', 'çünkü', 'göre',
  'üzere', 'değil', 'diye', 'şey', 'tüm', 'bütün',
]);

// Küçük, tablo tabanlı Türkçe ek soyma: en uzun ek önce denenir, kök ≥3 kalmalı,
// en fazla 2 tur. Örn. farkı→fark, kitabı→kitab→kitap, kitaplarımdan→kitap.
const TURKCE_EKLER = [
  'larındaki', 'lerindeki', 'larından', 'lerinden', 'larımdan', 'lerimden',
  'larıyla', 'leriyle', 'larımız', 'lerimiz', 'larınız', 'leriniz',
  'larım', 'lerim', 'ların', 'lerin', 'lardan', 'lerden', 'larda', 'lerde',
  'ları', 'leri', 'lar', 'ler',
  'ndaki', 'ndeki', 'daki', 'deki', 'taki', 'teki',
  'ından', 'inden', 'undan', 'ünden', 'ndan', 'nden',
  'ımız', 'imiz', 'umuz', 'ümüz', 'nız', 'niz', 'nuz', 'nüz',
  'nın', 'nin', 'nun', 'nün',
  'ında', 'inde', 'unda', 'ünde', 'dan', 'den', 'tan', 'ten', 'da', 'de', 'ta', 'te',
  'yla', 'yle', 'ya', 'ye', 'la', 'le', 'ca', 'ce', 'ça', 'çe',
  'sı', 'si', 'su', 'sü', 'ı', 'i', 'u', 'ü',
  'lık', 'lik', 'luk', 'lük', 'lı', 'li', 'lu', 'lü', 'sız', 'siz', 'suz', 'süz',
  // NOT: 'cı/ci/çı/çi…' türetme ekleri bilinçli olarak YOK: 'ağacı' (ağaç+ı)
  // gibi kelimeleri 'ağa'ya indiriyordu. Kaybedilen "yolcu→yol" türü eşleşme
  // kişisel ölçekte kabul edilebilir.
  'mak', 'mek', 'mış', 'miş', 'muş', 'müş', 'ıyor', 'iyor', 'uyor', 'üyor', 'acak', 'ecek',
  'dir', 'dır', 'dur', 'dür', 'tir', 'tır', 'tur', 'tür',
];
const ARAMA_EKLER = [...new Set(TURKCE_EKLER)].sort(
  (a, b) => b.length - a.length || a.localeCompare(b, 'tr'),
);

/** Arama normalizasyonu: İ/I/ı → i (ASCII kısaltmaları bozmadan, Türkçe geniş eşleme). */
function aramaKucuk(s) {
  return String(s ?? '')
    .replace(/[İIı]/g, 'i')
    .toLowerCase();
}

/** Türkçe ek soyucu: harf dizisini köke indirger (en iyi çaba, deterministik). */
function trKok(token) {
  if (!/^\p{L}+$/u.test(token) || token.length < 4) return token; // sayı/çok kısa: dokunma
  let s = token;
  for (let tur = 0; tur < 2; tur++) {
    if (s.length < 4) break;
    const ek = ARAMA_EKLER.find((e) => s.length - e.length >= 3 && s.endsWith(e));
    if (!ek) break;
    s = s.slice(0, -ek.length);
  }
  if (s !== token) {
    // Ünsüz yumuşaması: kitab→kitap, ağac→ağaç, reng→renk, çocuğ→çocuk
    s = s
      .replace(/b$/, 'p')
      .replace(/c$/, 'ç')
      .replace(/d$/, 't')
      .replace(/g$/, 'k')
      .replace(/ğ$/, 'k');
  }
  return s;
}

/** Sertleşme/yumuşama çiftleri: iki yönlü terim varyantları (kayıt↔kaydı, kitap↔kitabı). */
const SERTLESEN = { b: 'p', c: 'ç', d: 't', g: 'k', ğ: 'k' };
const YUMUSAYAN = { p: 'b', ç: 'c', t: 'd', k: 'g' };

/**
 * Kökün arama varyantları: kök + ünsüz yumuşama/sertleşme karşılığı.
 * Böylece "kayıt" ile "kaydı", "çocuk" ile "çocuğu" aynı terime düşer.
 */
function terimVaryantlari(kok) {
  const set = new Set([kok]);
  const son = kok.at(-1);
  if (SERTLESEN[son]) set.add(kok.slice(0, -1) + SERTLESEN[son]);
  if (YUMUSAYAN[son]) set.add(kok.slice(0, -1) + YUMUSAYAN[son]);
  if (son === 'k') set.add(kok.slice(0, -1) + 'ğ');
  return [...set];
}

/** Metni arama tokenlarına ayırır: küçük harf, noktalama ayır, durakli ele, ek soya. */
function tokenize(metin) {
  const tokenler = [];
  for (const ham of aramaKucuk(metin).split(/[^\p{L}\p{N}]+/u)) {
    if (!ham || ham.length < 2 || ham.length > 48) continue;
    if (ARAMA_DURAKLI.has(ham)) continue;
    const kok = trKok(ham);
    if (kok && kok.length >= 2) tokenler.push(kok);
  }
  return tokenler;
}

function indeksDosyaDamgasi(st) {
  return typeof st.mtimeNs === 'bigint'
    ? { mtimeNs: st.mtimeNs.toString(), boyut: Number(st.size) }
    : { mtimeMs: st.mtimeMs, boyut: st.size };
}

/** Tek dosyanın indeks kaydı: tf haritası (varyantlarla) + uzunluk + filtre alanları. */
function indeksBelgesi(metin, damga, hash) {
  const tokenler = tokenize(metin);
  const terimler = {};
  for (const kok of tokenler) {
    for (const t of terimVaryantlari(kok)) terimler[t] = (terimler[t] ?? 0) + 1;
  }
  const { veri } = frontMatter(metin);
  const dizi = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  return {
    ...damga,
    sha256: hash,
    uzunluk: tokenler.length,
    terimler,
    tur: typeof veri.tur === 'string' ? veri.tur : '',
    projeler: dizi(veri.projeler),
    repolar: dizi(veri.repolar),
  };
}

function indeksOku() {
  try {
    const j = JSON.parse(oku(INDEKS_YOLU));
    if (j && j.surum === INDEKS_SURUM && j.belgeler && typeof j.belgeler === 'object') return j;
  } catch {
    /* yok ya da bozuk: yeni indeks kurulur */
  }
  return { surum: INDEKS_SURUM, guncelleme: '', belgeler: {} };
}

/** İndeksi atomik yazar (git dışı); yazılamazsa arama yine çalışır. */
function indeksYaz(veri) {
  let gecici = null;
  try {
    mkdirSync(CALISMA, { recursive: true });
    gecici = `${INDEKS_YOLU}.aklimda-tmp-${process.pid}-${Date.now()}`;
    writeFileSync(gecici, JSON.stringify(veri), 'utf8');
    renameSync(gecici, INDEKS_YOLU);
    gecici = null;
  } catch (e) {
    if (gecici) {
      try {
        unlinkSync(gecici);
      } catch {
        /* geçici dosya kalmadıysa sorun değil */
      }
    }
    console.error(`! indeks yazılamadı (arama yine çalışır): ${kisalt(e.message, 160)}`);
  }
}

/** Artımlı indeks: değişmeyen dosyalar korunur, değişenler yeniden tokenize edilir. */
function indeksGuncelle(zorla = false) {
  const eski = zorla ? { belgeler: {} } : indeksOku();
  const belgeler = {};
  let ayni = 0;
  let tazelenen = 0;
  let degisen = 0;
  let okunamayan = 0;
  for (const yol of mdDosyalar(KOK)) {
    const rel = gorece(yol);
    const e = eski.belgeler[rel];
    const nanosaniye = typeof e?.mtimeNs === 'string';
    let damga;
    try {
      damga = indeksDosyaDamgasi(statSync(yol, nanosaniye ? { bigint: true } : undefined));
    } catch {
      continue;
    }
    const ayniZaman = nanosaniye ? e.mtimeNs === damga.mtimeNs : e?.mtimeMs === damga.mtimeMs;
    if (!zorla && e && ayniZaman && e.boyut === damga.boyut) {
      belgeler[rel] = e;
      ayni++;
      continue;
    }
    let metin;
    try {
      metin = oku(yol);
    } catch (err) {
      okunamayan++;
      console.error(`! indekse alınamadı (kilit/izin): ${rel} (${kisalt(err.message, 100)})`);
      continue;
    }
    const hash = sha256(metin);
    if (!zorla && e && e.sha256 === hash) {
      belgeler[rel] = { ...e, ...damga };
      tazelenen++;
      continue;
    }
    belgeler[rel] = indeksBelgesi(metin, damga, hash);
    degisen++;
  }
  const indeks = { surum: INDEKS_SURUM, guncelleme: new Date().toISOString(), belgeler };
  const silinen = Object.keys(eski.belgeler).filter((rel) => !(rel in belgeler)).length;
  if (degisen || tazelenen || silinen) indeksYaz(indeks);
  return { indeks, ayni, tazelenen, degisen, silinen, okunamayan, toplam: Object.keys(belgeler).length };
}

/** BM25 (k1=1.5, b=0.75) ile sıralama; deterministik tie-break = yol. */
function bm25Ara(sorgu, belgeler, filtre) {
  const qKokler = [...new Set(tokenize(sorgu))];
  const qTokenler = [...new Set(qKokler.flatMap((k) => terimVaryantlari(k)))];
  const kayitlar = Object.entries(belgeler).filter(([rel, b]) => filtre(rel, b));
  const toplam = Object.keys(belgeler).length;
  if (!qTokenler.length || !kayitlar.length) {
    return { sonuclar: [], qKokler, qTokenler, belge: kayitlar.length, toplam };
  }
  const N = kayitlar.length;
  const ortUzunluk = kayitlar.reduce((s, [, b]) => s + (b.uzunluk || 0), 0) / N || 1;
  const df = new Map();
  for (const t of qTokenler) {
    df.set(t, kayitlar.reduce((n, [, b]) => n + (b.terimler?.[t] ? 1 : 0), 0));
  }
  const sonuclar = [];
  const kokVaryantlari = new Map(qKokler.map((k) => [k, terimVaryantlari(k)]));
  for (const [rel, b] of kayitlar) {
    let puan = 0;
    for (const t of qTokenler) {
      const tf = b.terimler?.[t] ?? 0;
      if (!tf) continue;
      const n = df.get(t) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const norm = BM25_K1 * (1 - BM25_B + (BM25_B * (b.uzunluk || 0)) / ortUzunluk);
      puan += idf * ((tf * (BM25_K1 + 1)) / (tf + norm));
    }
    if (puan > 0) {
      const eslesen = qKokler.filter((kok) => kokVaryantlari.get(kok).some((t) => b.terimler?.[t]));
      sonuclar.push({ rel, puan, eslesen });
    }
  }
  sonuclar.sort((a, b) => b.puan - a.puan || a.rel.localeCompare(b.rel, 'tr'));
  return { sonuclar, qKokler, qTokenler, belge: N, toplam };
}

function aramaFiltresi(proje, tur) {
  const kapsam = trKucuk(proje) ? projeKapsami(proje) : null;
  const t = aramaKucuk(tur);
  const kartYolu = kapsam?.kart ? `projeler/${kapsam.kart.dosya}` : null;
  return (rel, b) => {
    if (t && aramaKucuk(b.tur ?? '') !== t) return false;
    return !kapsam || rel === kartYolu || kapsam.eslesir(b);
  };
}

/** Sonucun ilk eşleşen satırından kısa alıntı (indeksle aynı normalizasyon; yoksa ilk satır). */
function aramaSnippet(rel, kelimeler, qKokler = [], qTokenler = []) {
  try {
    const { govde } = frontMatter(oku(join(KOK, rel)));
    const satirlar = govde
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const hedefler = kelimeler.map((s) => aramaKucuk(s)).filter((h) => h && !ARAMA_DURAKLI.has(h));
    for (const s of satirlar) {
      const k = aramaKucuk(s);
      if (hedefler.some((h) => h && k.includes(h))) return kisalt(temizMetin(s), 140);
    }
    if (qKokler.length) {
      for (const s of satirlar) {
        if (tokenize(s).some((t) => qKokler.includes(t) || qTokenler.includes(t))) {
          return kisalt(temizMetin(s), 140);
        }
      }
    }
    return kisalt(temizMetin(satirlar.find((s) => !s.startsWith('#')) ?? satirlar[0] ?? ''), 140);
  } catch {
    return '';
  }
}

/** Blood tam yenileme yapar; tamamlanan indeks sonraki Node aramalarına devredilir. */
function bloodArama(sorgu, { limit, proje, tur }) {
  const tercih = process.env.AKLIMDA_BLOOD_ARA?.trim();
  if (tercih === '0') return null;
  const varsayilan = process.platform === 'win32' ? 'aklimda_ara.exe' : 'aklimda_ara';
  const motor = tercih ? resolve(tercih) : join(KAYNAK, 'deneyler', 'blood-ara', varsayilan);
  if (!existsSync(motor)) return null;

  const gecici = join(CALISMA, 'indeks.aklimda-tmp-' + randomUUID());
  try {
    mkdirSync(CALISMA, { recursive: true });
    const args = [KOK, gecici, sorgu, '--limit', String(limit), '--refresh'];
    if (proje) args.push('--proje', proje);
    if (tur) args.push('--tur', tur);
    const cevap = JSON.parse(execFileSync(motor, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    }));
    if (!cevap || cevap.protocol !== 2) return null;
    const { documents, eligible, matches, hits } = cevap;
    if (![documents, eligible, matches].every((n) => Number.isSafeInteger(n) && n >= 0)
      || documents < eligible || eligible < matches
      || !Array.isArray(hits) || hits.length !== Math.min(matches, limit)
      || !hits.every((hit) => hit && typeof hit.path === 'string' && Number.isFinite(hit.score)
        && Array.isArray(hit.matched) && hit.matched.every((kok) => typeof kok === 'string')
        && typeof hit.snippet === 'string')) return null;
    const aktarilan = JSON.parse(oku(gecici));
    const belgeler = aktarilan?.belgeler;
    if (aktarilan?.surum !== INDEKS_SURUM || !belgeler || typeof belgeler !== 'object'
      || Array.isArray(belgeler)) return null;
    const kayitlar = Object.values(belgeler);
    if (kayitlar.length !== documents || !kayitlar.every((b) => b
      && typeof b.mtimeNs === 'string' && /^-?\d+$/.test(b.mtimeNs)
      && Number.isSafeInteger(b.boyut) && b.boyut >= 0 && /^[0-9a-f]{64}$/i.test(b.sha256)
      && Number.isSafeInteger(b.uzunluk) && b.uzunluk >= 0 && b.terimler && typeof b.terimler === 'object'
      && typeof b.tur === 'string' && Array.isArray(b.projeler) && Array.isArray(b.repolar))) return null;
    renameSync(gecici, INDEKS_YOLU);
    return {
      toplam: documents,
      belge: eligible,
      eslesme: matches,
      sonuclar: hits.map(({ path, score, matched, snippet }) => ({
        rel: path, puan: score, eslesen: matched, alinti: snippet,
      })),
    };
  } catch {
    return null;
  } finally {
    try { unlinkSync(gecici); } catch { /* başarıyla taşınmış ya da hiç yazılmamış olabilir */ }
  }
}

function nodeArama(sorgu, { limit, proje, tur, yenile }) {
  const g = indeksGuncelle(yenile);
  if (g.degisen || g.tazelenen || g.silinen) {
    console.error(
      `! indeks güncellendi: ${g.degisen} yeniden, ${g.tazelenen} mtime, ${g.silinen} silinmiş; toplam ${g.toplam} belge`,
    );
  }
  const gecersizKararlar = new Set(
    kararKayitlari().filter((k) => k.gecersiz).map((k) => `kararlar/${k.dosya}`),
  );
  const kapsamFiltresi = aramaFiltresi(proje, tur);
  const { sonuclar, qKokler, qTokenler, belge, toplam } = bm25Ara(
    sorgu,
    g.indeks.belgeler,
    (rel, b) => !gecersizKararlar.has(rel) && kapsamFiltresi(rel, b),
  );
  const kelimeler = sorgu
    .split(/\s+/)
    .map((s) => s.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  return {
    toplam, belge, eslesme: sonuclar.length,
    sonuclar: sonuclar.slice(0, limit).map((sonuc) => ({
      ...sonuc, alinti: aramaSnippet(sonuc.rel, kelimeler, qKokler, qTokenler),
    })),
  };
}

/** `ara` / `bul`: BM25 sıralı sonuç listesi. Salt okunur çıktı; indeks git dışı. */
function ara(sorgu, { limit = ARAMA_LIMIT, proje = '', tur = '' } = {}) {
  if (!sorgu) {
    console.error(
      'Kullanım: node araclar/aklimda.mjs --hafiza <dizin> ara "kelime" [--proje <ad>] [--tur <tur>] [--limit N] [--yenile]',
    );
    process.exitCode = 2;
    return;
  }
  const qKokler = [...new Set(tokenize(sorgu))];
  if (!qKokler.length) {
    console.error('✖ Sorguda anlamlı kelime yok (yalnız durakli/noktalama). Farklı bir kelime dene.');
    process.exitCode = 2;
    return;
  }
  const secenekler = { limit, proje, tur, yenile: BAYRAKLAR.has('--yenile') };
  const blood = secenekler.yenile ? bloodArama(sorgu, secenekler) : null;
  const { sonuclar, belge, toplam, eslesme } = blood ?? nodeArama(sorgu, secenekler);
  const L = [];
  const kokMetni = qKokler.length && qKokler.join(' ') !== aramaKucuk(sorgu).trim() ? ` → ${qKokler.join(' ')}` : '';
  L.push(`# ara — "${sorgu}"${kokMetni}`);
  L.push(
    `Kökler: ${qKokler.length ? qKokler.join(', ') : '—'} · Kapsam: ${proje ? `proje=${proje}` : 'tümü'}${tur ? ` · tür=${tur}` : ''}`,
  );
  L.push(
    `${toplam} belge · ${belge} filtreye uygun · ${eslesme} eşleşme` +
      `${eslesme > limit ? ` (ilk ${limit})` : ''}` +
      `${proje ? ` · proje=${proje}` : ''}${tur ? ` · tür=${tur}` : ''}`,
  );
  L.push('');
  if (!eslesme) {
    L.push('_Eşleşme yok._ Farklı bir kelime dene; gerekirse `ara --yenile`.');
  }
  for (const [i, s] of sonuclar.entries()) {
    L.push(`${i + 1}. ${s.puan.toFixed(2)}  ${s.rel}`);
    const sn = s.alinti;
    const etiket = s.eslesen?.length ? `eşleşen: ${s.eslesen.join(', ')} · ` : '';
    if (etiket || sn) L.push(`   ${etiket}${sn}`);
  }
  console.log(L.join('\n'));
}

// ---------- git ----------

function git(args, sessiz = true, girdi) {
  try {
    const env = { ...process.env };
    for (const ad of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[ad];
    if (args[0] === 'status') env.GIT_OPTIONAL_LOCKS = '0';
    const cikti = execFileSync('git', args, {
      cwd: KOK,
      env,
      encoding: 'utf8',
      input: girdi,
      stdio: sessiz ? [girdi ? 'pipe' : 'ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
    });
    return { ok: true, cikti: args.includes('-z') ? cikti : (cikti ?? '').trim(), kod: 0 };
  } catch (e) {
    return {
      ok: false,
      kod: e.status ?? 1,
      cikti: ((e.stdout ?? '') + (e.stderr ?? '')).toString().trim(),
    };
  }
}

function depoVarMi() {
  const sonuc = git(['rev-parse', '--is-inside-work-tree', '--show-prefix']);
  return sonuc.ok && sonuc.cikti === 'true';
}

function commitMesaji(arguman, son) {
  const yer = son?.repolar?.join(', ') || son?.projeler?.join(', ') || 'aklimda';
  let ozet = arguman || son?.baslik || 'hafıza güncellemesi';
  // "aklimda / ikinci beyin kurulumu" gibi başlıklarda repo adını tekrar etme
  const ilkYer = (yer ?? '').split(',')[0].trim();
  if (ilkYer) ozet = ozet.replace(new RegExp(`^${regexMetni(ilkYer)}\\s*\\/\\s*`, 'i'), '');
  return `kayit: ${yer} — ${kisalt(ozet, 60)}`;
}

function gitDurumu() {
  const durum = git(['status', '--porcelain=v1', '-z', '--branch', '--untracked-files=all', '--no-renames']);
  const [dalDurumu = '', ...satirlar] = durum.ok ? durum.cikti.split('\0') : [];
  return {
    ok: durum.ok,
    dalDurumu,
    degisiklikler: satirlar.filter(Boolean).map((satir) => ({
      kod: satir.slice(0, 2),
      yol: satir.slice(3),
    })),
  };
}

/** Çakışma/unmerged durumu: git status kodları + çakışma işaretleri. */
function catismaVarMi({ ok, degisiklikler } = gitDurumu()) {
  if (!ok) return ['git status okunamadı'];
  const bulgular = degisiklikler
    .filter(({ kod }) => /^(UU|AA|DD|AU|UA|DU|UD)$/.test(kod))
    .map(({ yol }) => `${yol} (unmerged)`);
  for (const { yol: f } of degisiklikler.slice(0, 300)) {
    try {
      const m = oku(join(KOK, f));
      if (/^<{7} /m.test(m) && /^>{7} /m.test(m)) bulgular.push(`${f} (conflict marker)`);
    } catch {
      /* silinmiş/binary/okunamayan dosya */
    }
  }
  return [...new Set(bulgular)];
}


function notBaglantilariniHazirla(depoVar, durum) {
  const dizinler = ['kayitlar', 'kararlar', 'projeler'];
  const adaylar = depoVar ? git(['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...dizinler]) : null;
  if (adaylar && !adaylar.ok) throw new Error('Bağlantılar için kayıt dosyaları listelenemedi.');
  const kayitYollari = adaylar
    ? new Set(adaylar.cikti.split('\0').filter((yol) => yol.endsWith('.md')))
    : dizinler.flatMap((dizin) => mdDosyalar(join(KOK, dizin)).map(gorece));

  const degisiklikler = new Map();
  for (const yol of kayitYollari) {
    const tam = join(KOK, yol);
    if (!lstatSync(tam, { throwIfNoEntry: false })?.isFile()) continue;
    repoYolu(yol);
    const metin = oku(tam);
    const { veri, hata } = frontMatter(metin);
    if (hata) continue;

    const kaynaklar = Array.isArray(veri.kaynaklar) ? veri.kaynaklar : [];
    const eskiKararlar = yol.startsWith('kararlar/')
      ? etiketDizisi(veri.yerine_gecer).map((ad) => 'kararlar/' + basename(ad.trim()))
      : [];
    const satirlar = new Set();
    for (const [etiket, hedefler] of [['Kaynak', kaynaklar], ['Yerine geçtiği karar', eskiKararlar]]) {
      for (const ham of hedefler) {
        const hedef = String(ham).trim().replaceAll('\\', '/');
        if (!hedef || /[\[\]#|^:\r\n]/.test(hedef) || /^(?:\/|~\/)/.test(hedef) || hedef.split('/').includes('..')) continue;
        try {
          const hedefYolu = resolve(KOK, hedef);
          if (hedefYolu !== durum?.dosya || existsSync(hedefYolu)) repoYolu(hedef);
          const baglanti = gorece(hedefYolu);
          if (baglanti !== yol) satirlar.add(`- ${etiket}: [[${baglanti}]]`);
        } catch {
          // Geçersiz hedefleri doğrulama raporlar.
        }
      }
    }

    const satirSonu = metin.includes('\r\n') ? '\r\n' : '\n';
    const blok = satirlar.size
      ? ['', '', '<!-- aklimda:baglantilar -->', ...satirlar, '<!-- /aklimda:baglantilar -->', ''].join(satirSonu)
      : '';
    const yeniMetin = NOT_BAGLANTI_BLOGU.test(metin)
      ? metin.replace(NOT_BAGLANTI_BLOGU, (eslesen, baslangic) =>
        blok || (baslangic + eslesen.length < metin.length ? satirSonu + satirSonu : ''))
      : metin + blok;
    if (yeniMetin !== metin) degisiklikler.set(yol, { tam, metin, yeniMetin });
  }
  return degisiklikler;
}

function notBaglantilariniYaz(degisiklikler) {
  for (const { tam, metin, yeniMetin } of degisiklikler.values()) {
    const gecici = `${tam}.aklimda-tmp-${process.pid}`;
    writeFileSync(gecici, yeniMetin, { encoding: 'utf8', flag: 'wx', mode: statSync(tam).mode });
    try {
      if (oku(tam) !== metin) throw new Error(`Bağlantılar hazırlanırken not değişti: ${gorece(tam)}`);
      renameSync(gecici, tam);
    } finally {
      if (existsSync(gecici)) unlinkSync(gecici);
    }
  }
}

function kayitDosyalari(degisiklikler, durumDegisti, notDegisiklikleri) {
  const yollar = new Set(degisiklikler.map(({ yol }) => yol));
  if (durumDegisti) yollar.add('DURUM.md');
  for (const yol of notDegisiklikleri.keys()) yollar.add(yol);
  const dosyalar = [...yollar].filter((yol) =>
    /^(?:kayitlar|kararlar|projeler|sablonlar|beceriler|docs)\/.*\.md$/i.test(yol) ||
    /^(?:araclar|testler)\/.*\.(?:[cm]?js|[cm]?ts|json|md)$/i.test(yol) ||
    /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(yol) ||
    /^(?:DURUM\.md|AGENTS\.md|BEYIN(?:\.en)?\.md|README(?:\.en)?\.md|LICENSE|beyin\.json|package\.json|\.gitignore|\.gitattributes|gelen\/README\.md)$/.test(yol));
  return { dosyalar, kapsamDisi: yollar.size - dosyalar.length };
}

function kayitPlaniniYaz({ dosyalar, kapsamDisi }) {
  console.log(dosyalar.length ? `   Commit edilecek ${dosyalar.length} dosya:` : '   Kayıt kapsamında değişiklik yok.');
  for (const yol of dosyalar) console.log('     ' + JSON.stringify(yol));
  if (kapsamDisi) console.log(`   Kayıt kapsamı dışında ${kapsamDisi} dosya var.`);
}

function kayitCommiti(dosyalar, mesaj) {
  const yolBayraklari = ['--pathspec-from-file=-', '--pathspec-file-nul'];
  const girdi = dosyalar.join('\0') + '\0';
  const eklendi = git(['--literal-pathspecs', 'add', '-A', ...yolBayraklari], true, girdi);
  if (!eklendi.ok) {
    console.error('   ✖ git add başarısız: ' + kisalt(eklendi.cikti, 300));
    return 4;
  }
  const commit = git(['--literal-pathspecs', 'commit', '--only', '-m', mesaj, ...yolBayraklari], true, girdi);
  if (!commit.ok) {
    console.error('   ✖ commit başarısız: ' + kisalt(commit.cikti, 300));
    return 1;
  }
  return 0;
}

/**
 * `kaydet`: çakışma kontrolü, DURUM, denetim ve yerel commit.
 * `--kuru`: DURUM'u bellekte hazırla, denetle ve Git değişikliklerini listele.
 */
function kaydet(arguman, kuru = false) {
  const depoVar = depoVarMi();
  if (!kuru && !depoVar) {
    console.error('   ✖ Git deposu bulunamadı.');
    process.exitCode = 1;
    return;
  }
  const durumOnce = depoVar ? gitDurumu() : { ok: true, dalDurumu: '', degisiklikler: [] };
  const catismalar = catismaVarMi(durumOnce);
  if (catismalar.length) {
    console.error('   ✖ Çakışma var, DURUM.md yazılmadı:');
    for (const c of catismalar.slice(0, 10)) console.error('     - ' + c);
    process.exitCode = 4;
    return;
  }
  if (!kuru) kilitTazele();

  const d = kuru ? durumHazirla() : durumYaz();
  const ozetDurumu = d.degisti ? (kuru ? 'yenilenecek' : 'yenilendi') : 'güncel';
  console.log(`2) DURUM.md ${ozetDurumu} · ${d.oturum} oturum, ${d.kart} kart, ${d.karar} karar, ${d.acik} açık iş.`);
  if (!kuru) kilitTazele();

  let notDegisiklikleri;
  try {
    notDegisiklikleri = notBaglantilariniHazirla(depoVar, kuru ? d : null);
  } catch (e) {
    console.error(`   ✖ Not bağlantıları hazırlanamadı: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  console.log('3) Denetim…');
  const rapor = dogrula(true, kuru ? d : null, notDegisiklikleri);
  if (rapor.hatalar.length) {
    console.error('   ✖ Hata var, commit edilmedi:');
    for (const h of rapor.hatalar) console.error('     - ' + h);
    process.exitCode = 1;
    return;
  }
  if (rapor.uyarilar.length) {
    console.log(`   ! ${rapor.uyarilar.length} uyarı (commit engellenmedi). İlk 5:`);
    for (const u of rapor.uyarilar.slice(0, 5)) console.log('     - ' + u);
  }

  const plan = kayitDosyalari(durumOnce.degisiklikler, d.degisti, notDegisiklikleri);
  if (notDegisiklikleri.size) {
    console.log(`   ${notDegisiklikleri.size} notun Obsidian bağlantıları ${kuru ? 'güncellenecek' : 'güncelleniyor'}.`);
  }
  kayitPlaniniYaz(plan);
  if (kuru) {
    console.log('\n✓ (kuru) Salt okunur denetim ve önizleme tamam.');
    return;
  }

  try {
    notBaglantilariniYaz(notDegisiklikleri);
  } catch (e) {
    console.error(`   ✖ Not bağlantıları yazılamadı, commit edilmedi: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  const degisiklikVar = plan.dosyalar.length > 0;
  if (degisiklikVar) {
    const mesaj = commitMesaji(arguman, d.sonCommitOturumu);
    const kod = kayitCommiti(plan.dosyalar, mesaj);
    if (kod) {
      process.exitCode = kod;
      return;
    }
    console.log('4) Commit: ' + mesaj);
  }
  console.log('\n✓ Hafıza yerelde kaydedildi.');
}

// ---------- kurulum ----------

function githubUzak(r) {
  const u = git(['-C', r, 'remote', 'get-url', 'origin']);
  if (!u.ok || !u.cikti) return null;
  const m = u.cikti.match(/github\.com[:/]([^/]+)\/([^/\s]+?)(?:\.git)?$/i);
  if (!m) return null;
  return { owner: m[1], repo: m[2].replace(/\.git$/i, '') };
}

function kur() {
  const english = BAYRAKLAR.has('--en');
  const cli = 'node "' + MOTOR.replaceAll('\\', '/') + '" --hafiza "' + KOK.replaceAll('\\', '/') + '"';
  const protokol = join(KOK, english ? 'BEYIN.en.md' : 'BEYIN.md').replaceAll('\\', '/');
  const satirlar = english ? [
    '## Personal memory (Aklımda)',
    '- At the start of a session, run `' + cli + ' context` from the active project directory.',
    '- Follow the memory protocol at `' + protokol + '`. Read the relevant project card or search by project if you need more context.',
    '- At the end of a substantive session, write a short record using the session template, then run `' + cli + ' kaydet` to commit it locally.',
    '- Keep credentials and raw chat transcripts out of notes. Ask before accessing memory for a shared session.',
  ] : [
    '## Kişisel hafıza (Aklımda)',
    '- Oturum başında, çalıştığın proje dizininden `' + cli + ' context` çalıştır.',
    '- `' + protokol + '` içindeki protokolü izle. Ayrıntı için ilgili proje kartını oku veya proje filtresiyle ara.',
    '- Kayda değer oturum sonunda şablona göre kısa bir not yaz ve `' + cli + ' kaydet` ile yerel commit oluştur.',
    '- Şifreleri ve ham sohbet dökümlerini notlara yazma. Paylaşımlı bir oturumda hafızaya erişmeden önce sor.',
  ];
  console.log(satirlar.join('\n'));
}

// ---------- sürüm ----------

/** `surum`: package.json sürümü + Node sürümü (dosya yazmaz). */
function surum() {
  let v = '';
  try {
    v = String(JSON.parse(oku(join(KAYNAK, 'package.json'))).version ?? '');
  } catch {
    /* package.json yok/bozuk */
  }
  if (!v) {
    console.error('✖ Sürüm okunamadı: package.json yok ya da "version" alanı bozuk.');
    process.exitCode = 2;
    return;
  }
  const anaSurum = Number(process.versions.node.split('.')[0]);
  if (!Number.isInteger(anaSurum) || anaSurum < 22) {
    console.error(`! Node ${process.version} — bu araç Node ≥22 bekler (package.json engines).`);
  }
  console.log(`Aklımda ${v} · Node ${process.version}`);
  console.log(`kaynak / source: ${KAYNAK}`);
  if (hafiza) console.log(`hafıza / memory: ${KOK}`);
  console.log('Protokol / Protocol: BEYIN.md · BEYIN.en.md');
}

// ---------- yönlendirme ----------

switch (KOMUT) {
  case 'durum': {
    if (!kilitAl('durum')) {
      kilitHatasi();
      break;
    }
    try {
      const d = durumYaz();
      console.log(oku(d.dosya));
      console.log(`\n✓ DURUM.md ${d.degisti ? 'yenilendi' : 'güncel'} (${d.oturum} oturum, ${d.acik} açık iş).`);
    } finally {
      kilitBirak();
    }
    break;
  }
  case 'context':
  case 'baglam': {
    const proje = bayrakDegeri('--proje');
    if (!proje && argv.some((a) => a === '--proje' || a.startsWith('--proje='))) {
      console.error('✖ --proje için proje adı gerekli.');
      process.exitCode = 2;
      break;
    }
    console.log(baglam(proje || SERBEST || calismaProjesi()));
    break;
  }
  case 'bagla':
    projeBagla(SERBEST);
    break;
  case 'yakala': {
    const hedef = serbestArgumanlar(['--baslik', '--proje', '--islenmis']);
    await yakala(hedef, {
      baslik: bayrakDegeri('--baslik'),
      proje: bayrakDegeri('--proje'),
      islenmis: bayrakDegeri('--islenmis'),
      ozelIzin: BAYRAKLAR.has('--ozel-izin'),
    });
    break;
  }
  case 'ara':
  case 'bul': {
    const sorgu = serbestArgumanlar(['--proje', '--tur', '--limit']);
    const proje = bayrakDegeri('--proje');
    if (!proje.trim() && argv.some((a) => a === '--proje' || a.startsWith('--proje='))) {
      console.error('✖ --proje için proje adı gerekli.');
      process.exitCode = 2;
      break;
    }
    const hamLimit = bayrakDegeri('--limit');
    let limit = ARAMA_LIMIT;
    if (hamLimit) {
      const n = Number(hamLimit);
      if (!Number.isInteger(n) || n < 1 || n > 200) {
        console.error(`✖ --limit geçersiz: ${hamLimit} (1–200 arası tam sayı)`);
        process.exitCode = 2;
        break;
      }
      limit = n;
    }
    ara(sorgu, { limit, proje, tur: bayrakDegeri('--tur') });
    break;
  }
  case 'arsivle': {
    const ham = bayrakDegeri('--gun');
    let gun = ARSIV_GUN;
    if (ham) {
      const n = Number(ham);
      if (!Number.isInteger(n) || n < 1 || n > 3650) {
        console.error(`✖ --gun geçersiz: ${ham} (1–3650 arası tam sayı)`);
        process.exitCode = 2;
        break;
      }
      gun = n;
    }
    if (!BAYRAKLAR.has('--uygula')) {
      arsivle(gun, false);
      break;
    }
    if (!kilitAl('arsivle')) {
      kilitHatasi();
      break;
    }
    try {
      arsivle(gun, true);
    } finally {
      kilitBirak();
    }
    break;
  }
  case 'dogrula': {
    const r = dogrula(false);
    if (r.hatalar.length) process.exitCode = 1;
    else if (r.uyarilar.length) process.exitCode = 2;
    break;
  }
  case 'recap': {
    const serbest = serbestArgumanlar(['--gun', '--proje']);
    if (serbest) {
      console.error(`✖ recap serbest argüman almaz: "${serbest}" — kullanım: recap [--gun <n>] [--proje <ad>]`);
      process.exitCode = 2;
      break;
    }
    const ham = bayrakDegeri('--gun');
    let gun = RECAP_GUN;
    if (ham) {
      const n = Number(ham);
      if (!Number.isInteger(n) || n < 1 || n > 3650) {
        console.error(`✖ --gun geçersiz: ${ham} (1–3650 arası tam sayı)`);
        process.exitCode = 2;
        break;
      }
      gun = n;
    }
    recap(gun, bayrakDegeri('--proje'));
    break;
  }
  case 'kontrol':
    kontrol();
    break;
  case 'kaydet':
    if (BAYRAKLAR.has('--kuru')) {
      kaydet(SERBEST, true);
      break;
    }
    if (!kilitAl('kaydet')) {
      kilitHatasi();
      break;
    }
    try {
      kaydet(SERBEST);
    } finally {
      kilitBirak();
    }
    break;
  case 'surum':
  case 'sürüm':
    surum();
    break;
  case 'kilit':
    kilitDurum();
    break;
  case 'not-oku':
    try {
      notOku(argv[1]);
    } catch (e) {
      console.error(`✖ ${e.message}`);
      process.exitCode = 2;
    }
    break;
  case 'not-duzenle': {
    if (!kilitAl('not-duzenle')) {
      kilitHatasi();
      break;
    }
    try {
      notDuzenle(argv[1], bayrakDegeri('--edits'));
    } finally {
      kilitBirak();
    }
    break;
  }
  case 'kur':
    kur();
    break;
  default:
    console.log(`Aklımda — ikinci beyin

Kullanım: node araclar/aklimda.mjs --hafiza <dizin> <komut>

  durum      DURUM.md'yi yenile ve göster
  context    çalışma dizinindeki projenin durum kartı (≤2.000 karakter, dosya yazmaz)
  context --proje <ad>  belirtilen projenin durum kartı
  bagla <proje-kodu>   çalışılan deponun yerel Git ayarına proje kodunu yaz
  dogrula    front matter, link, sır ve tazelik denetimi
  recap [--gun <n>] [--proje <ad>]  son N günün kaynaklı iş sonuçları (yazmaz)
  kontrol    hafıza sağlık raporu: tazelik, eski açık işler, fm'siz kart ve gelen/ (yazmaz)
  ara <s>    hafızada BM25 araması [--proje <ad>] [--tur <tur>] [--limit N] [--yenile]
  bul <s>    ara alias'ı (eski alt-dizgi araması yerine BM25)
  yakala <url|dosya|metin> [--baslik "..."] [--proje <ad>]
             ham içeriği gelen/YYYY-MM-DD-<slug>.md kartına yaz (git dışı)
  yakala --islenmis <dosya>   işlenen yakalama kartını gelen/islenmis/ altına taşı
  arsivle [--gun 30] [--uygula]  30+ gün eski oturumları kayitlar/arsiv/ altına taşı
  kaydet     doğrula ve yerel Git commit oluştur (kilitli)
  kaydet --kuru  dosya yazmadan doğrula + commit edilecekleri listele
  surum      sürüm bilgisi (package.json + Node; yazmaz)
  kilit [--birak [--zorla]]  yazma kilidi durumu / bırak
  not-oku <dosya>  dosyanın sha256'sını yaz (yazmaz)
  not-duzenle <dosya> --sha256 <hash> --edits <edits.json>
             hash önkoşullu, atomik, yedekli düzenleme (kilitli)
  kur [--en]  kişisel ajan yapılandırmasına eklenecek talimatı yazdır

Çıkış kodları: 0 başarı · 1 hata · 2 önkoşul (sha/yol) · 3 kilit · 4 git/çakışma
`);
    if (KOMUT) process.exitCode = 2;
}
