import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const kaynak = fileURLToPath(new URL('..', import.meta.url));

function calistir(komut, args, cwd, basarili = true) {
  const sonuc = spawnSync(komut, args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Aklımda test',
      GIT_AUTHOR_EMAIL: 'aklimda@example.invalid',
      GIT_COMMITTER_NAME: 'Aklımda test',
      GIT_COMMITTER_EMAIL: 'aklimda@example.invalid',
    },
    timeout: 30000,
  });
  if (basarili) assert.equal(sonuc.status, 0, sonuc.stdout + sonuc.stderr);
  return sonuc;
}

function kur(args, basarili = true) {
  return calistir(process.execPath, ['araclar/kurulum.mjs', ...args], kaynak, basarili);
}

function cli(kok, ...args) {
  return calistir(process.execPath, ['araclar/aklimda.mjs', '--hafiza', kok, ...args], kaynak).stdout;
}

function gecici(t) {
  const ust = mkdtempSync(join(tmpdir(), 'aklimda-install-'));
  t.after(() => rmSync(ust, { recursive: true, force: true }));
  return ust;
}

test('empty memory, English templates and local commit with an unreachable remote', (t) => {
  const ust = gecici(t);
  const hafiza = join(ust, 'my memory');
  kur([hafiza]);

  assert.equal(calistir('git', ['remote'], hafiza).stdout.trim(), '');
  assert.match(cli(hafiza, 'dogrula'), /hata yok/);
  assert.equal(existsSync(join(hafiza, 'DURUM.md')), false);
  assert.equal(existsSync(join(hafiza, 'projeler/reading-room.md')), false);
  assert.match(cli(hafiza, 'kur', '--en'), /araclar\/aklimda\.mjs" --hafiza "[^\n]+\/my memory" context/);
  assert.equal(existsSync(join(hafiza, 'araclar')), false);

  const tarih = '2026-12-23';
  const kart = readFileSync(join(hafiza, 'sablonlar/project.en.md'), 'utf8')
    .replace('YYYY-MM-DD', tarih)
    .replace('# Project name', '# Library')
    .replace('Who is this for, and what problem does it solve?', 'Keep a catalogue.');
  const kartYolu = join(hafiza, 'projeler/library.md');
  writeFileSync(kartYolu, kart);
  const oturum = readFileSync(join(hafiza, 'sablonlar/session.en.md'), 'utf8')
    .replace('YYYY-MM-DD', tarih)
    .replace('HH:MM', '10:30')
    .replace('projeler: []', 'projeler: [library]')
    .replace('durum: devam', 'durum: tamam')
    .replace('sonuc: ""', 'sonuc: "Indexed the catalogue."')
    .replace('kaynaklar: []', 'kaynaklar: [projeler/library.md]');
  writeFileSync(join(hafiza, 'kayitlar/oturumlar/2026-12-23-1030-library-agent.md'), oturum);
  writeFileSync(join(hafiza, 'gelen/raw.md'), '# Raw material\n');

  calistir('git', ['remote', 'add', 'origin', join(ust, 'invalid-remote.git')], hafiza);
  assert.match(cli(hafiza, 'kaydet', '--kuru'), /önizleme tamam/);
  assert.equal(existsSync(join(hafiza, 'DURUM.md')), false);
  assert.match(cli(hafiza, 'kaydet'), /yerelde kaydedildi/);
  assert.match(cli(hafiza, 'context', '--proje', 'library'), /Keep a catalogue/);
  assert.match(cli(hafiza, 'ara', 'catalogue'), /library\.md/);

  const kayit = calistir('git', ['ls-files'], hafiza).stdout;
  for (const dosya of ['DURUM.md', 'LICENSE', 'projeler/library.md', '.gitignore', 'beyin.json']) {
    assert.ok(kayit.split(/\r?\n/).includes(dosya), dosya);
  }
  assert.doesNotMatch(kayit, /gelen\/|\.calisma\//);
  assert.equal(calistir('git', ['status', '--porcelain'], hafiza).stdout.trim(), '');
  assert.notEqual(kur([hafiza], false).status, 0);
  assert.equal(readFileSync(kartYolu, 'utf8'), kart);
});

test('demo is valid and setup rejects nested Git and existing paths', (t) => {
  const ust = gecici(t);
  const demo = join(ust, 'demo');
  const ikinciHafiza = join(ust, 'second-memory');
  kur([demo, '--demo']);
  kur([ikinciHafiza]);
  assert.doesNotMatch(cli(ikinciHafiza, 'context', '--proje', 'reading-room'), /Draft the first meeting agenda/);
  assert.match(cli(demo, 'kaydet'), /yerelde kaydedildi/);
  assert.equal(existsSync(join(ikinciHafiza, 'DURUM.md')), false);
  assert.equal(calistir('git', ['ls-files'], ikinciHafiza).stdout.trim(), '');
  assert.equal(calistir(process.execPath, ['araclar/aklimda.mjs', 'kaydet'], kaynak, false).status, 2);
  assert.match(cli(demo, 'dogrula'), /hata yok/);
  assert.match(cli(demo, 'context', '--proje', 'reading-room'), /Draft the first meeting agenda/);
  assert.match(cli(demo, 'context', '--proje', 'reading-room'), /a single Markdown|Keep the reading list/);
  unlinkSync(join(demo, 'beyin.json'));
  assert.match(cli(demo, 'context', '--proje', 'reading-room'), /Draft the first meeting agenda/);
  assert.equal(existsSync(join(demo, 'beyin.json')), false);
  const talimat = cli(demo, 'kur');
  const motor = join(kaynak, 'araclar', 'aklimda.mjs').replaceAll('\\', '/');
  const seciliHafiza = demo.replaceAll('\\', '/');
  assert.match(talimat, /Kişisel hafıza/);
  assert.ok(talimat.includes('node "' + motor + '" --hafiza "' + seciliHafiza + '" context'));

  const kaynakAlti = join(kaynak, 'memory-must-live-outside-source');
  const kaynakReddi = kur([kaynakAlti], false);
  assert.equal(kaynakReddi.status, 1);
  assert.match(kaynakReddi.stderr, /outside the source directory/);
  assert.equal(existsSync(kaynakAlti), false);

  const alt = join(demo, 'nested');
  const sonuc = kur([alt], false);
  assert.equal(sonuc.status, 1);
  assert.match(sonuc.stderr, /outside existing Git/);
  assert.equal(existsSync(alt), false);

  const varOlan = join(ust, 'existing');
  mkdirSync(varOlan);
  assert.notEqual(kur([varOlan], false).status, 0);
  assert.equal(existsSync(join(varOlan, '.git')), false);
});
