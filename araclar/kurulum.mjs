#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const kaynak = fileURLToPath(new URL('..', import.meta.url));
const [hedefArg, ...bayraklar] = process.argv.slice(2);
const kullanim = 'Usage / Kullanım: node araclar/kurulum.mjs <new-memory-folder> [--demo]';

const dosyalar = [
  '.gitattributes', 'sablonlar/gitignore', 'LICENSE',
  'AGENTS.md', 'BEYIN.md', 'BEYIN.en.md',
  'sablonlar/proje-karti.md', 'sablonlar/oturum.md', 'sablonlar/karar.md', 'sablonlar/konusma.md',
  'sablonlar/project.en.md', 'sablonlar/session.en.md', 'sablonlar/decision.en.md',
];

const gitOrtam = { ...process.env };
for (const anahtar of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) {
  delete gitOrtam[anahtar];
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, env: gitOrtam, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function tarih() {
  const simdi = new Date();
  const iki = (deger) => String(deger).padStart(2, '0');
  return [simdi.getFullYear(), iki(simdi.getMonth() + 1), iki(simdi.getDate())].join('-');
}

function demoYaz(hedef) {
  const bugun = tarih();
  for (const rel of [
    'projeler/reading-room.md',
    'kararlar/DATE-reading-room.md',
    'kayitlar/oturumlar/DATE-0900-reading-room-agent.md',
  ]) {
    const metin = readFileSync(join(kaynak, 'ornek', rel), 'utf8');
    const dosya = join(hedef, rel.replace('DATE', bugun));
    writeFileSync(dosya, metin.replaceAll('{{date}}', bugun), { flag: 'wx' });
  }
}

function kur() {
  const istenen = resolve(hedefArg);
  const ust = realpathSync(dirname(istenen));
  const hedef = join(ust, basename(istenen));
  const kaynakKoku = realpathSync(kaynak);
  if (existsSync(istenen)) throw new Error('Choose a directory that does not exist. / Henüz var olmayan bir dizin seç.');
  for (let dizin = ust; ; dizin = dirname(dizin)) {
    if (dizin === kaynakKoku) {
      throw new Error('Choose a folder outside the source directory. / Kaynak klasörünün dışında bir dizin seç.');
    }
    if (existsSync(join(dizin, '.git'))) {
      throw new Error('Choose a folder outside existing Git working trees. / Git depolarının dışında bir dizin seç.');
    }
    if (dirname(dizin) === dizin) break;
  }

  git(['--version'], ust);
  for (const rel of dosyalar) {
    if (!existsSync(join(kaynak, rel))) throw new Error('Missing source file / Eksik kaynak: ' + rel);
  }

  mkdirSync(hedef);
  try {
    for (const rel of ['sablonlar', 'projeler', 'kararlar', 'kayitlar/oturumlar', 'gelen']) {
      mkdirSync(join(hedef, rel), { recursive: true });
    }
    for (const rel of dosyalar) {
      const cikti = rel === 'sablonlar/gitignore' ? '.gitignore' : rel;
      copyFileSync(join(kaynak, rel), join(hedef, cikti));
    }
    if (bayraklar.includes('--demo')) demoYaz(hedef);
    git(['init', '-q', '-b', 'main', '--template='], hedef);
    writeFileSync(join(hedef, 'beyin.json'), '{ "bicim": 1 }\n', { flag: 'wx' });
  } catch (hata) {
    throw new Error('Setup stopped / Kurulum durdu (' + hedef + '): ' + (hata.stderr?.trim() || hata.message));
  }
  console.log('Memory folder / Hafıza dizini: ' + hedef);
  console.log('Verify / Doğrula: node "' + join(kaynak, 'araclar', 'aklimda.mjs').replaceAll('\\', '/') + '" --hafiza "' + hedef.replaceAll('\\', '/') + '" dogrula');
}

if (process.argv.slice(2).includes('--help')) {
  console.log(kullanim);
} else if (!hedefArg || hedefArg.startsWith('--') || bayraklar.length > 1 || bayraklar.some((arg) => arg !== '--demo')) {
  console.error(kullanim);
  process.exitCode = 2;
} else {
  try {
    kur();
  } catch (hata) {
    console.error(hata.message);
    process.exitCode = 1;
  }
}
