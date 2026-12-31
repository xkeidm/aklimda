import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const [bloodExe, nodeCli, memory] = process.argv.slice(2);
if (!bloodExe || !nodeCli || !memory) {
  console.error('Usage: node benchmark.mjs <Blood executable> <aklimda.mjs> <memory-directory>');
  process.exit(2);
}

const excluded = new Set(['.git', 'node_modules', '.obsidian', 'gelen', '.calisma']);
function copyMarkdown(source, target) {
  mkdirSync(target);
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isDirectory() && !excluded.has(entry.name)) copyMarkdown(from, to);
    if (entry.isFile() && entry.name.endsWith('.md')) copyFileSync(from, to);
  }
}

const defaultQueries = [
  'aklımda', 'bellek', 'oturum kayıtları', 'kurulum', 'markdown bağlantıları',
  'yeni bilgisayar', 'kararlar', 'yerine geçer', 'Windows PowerShell', 'hata',
  'geliştirme', 'zzaklimdabulunmazzz',
];
const queries = [
  ...defaultQueries.map(query => ({ query })),
  { query: 'kurulum', project: 'reading-room' },
  { query: 'bellek', project: 'Reading Room' },
  { query: 'hafıza', project: 'sample-project' },
  { query: 'hata', project: 'demo-app' },
  { query: 'karar', kind: 'karar' },
  { query: 'oturum kayıtları', kind: 'OTURUM' },
  { query: 'kurulum', project: 'reading-room', kind: 'oturum' },
  { query: 'hafıza', project: 'sample-project', kind: 'proje' },
  { query: 'bellek', project: 'zzbulunmayanproje' },
  { query: 'bellek', kind: 'zzbulunmayantur' },
];
const repetitions = Number(process.env.AKLIMDA_BENCH_REPEATS ?? 5);
assert.ok(Number.isInteger(repetitions) && repetitions > 0);

function filterArgs({ project, kind, limit = 10 }) {
  const args = ['--limit', String(limit)];
  if (project) args.push('--proje', project);
  if (kind) args.push('--tur', kind);
  return args;
}

function execute(command, args, env = process.env) {
  const before = performance.now();
  const run = spawnSync(command, args, { env, encoding: 'utf8', timeout: 60_000, windowsHide: true });
  const ms = performance.now() - before;
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr);
  return { text: run.stdout, ms };
}

function resultNode(test, refresh, directory = snapshot) {
  const args = [resolve(nodeCli), '--hafiza', directory, 'ara', test.query, ...filterArgs(test)];
  if (refresh) args.push('--yenile');
  const run = execute(process.execPath, args, { ...process.env, AKLIMDA_BLOOD_ARA: '0' });
  const counts = run.text.match(/(\d+) belge · (\d+) filtreye uygun · (\d+) eşleşme/u);
  assert.ok(counts, 'Aklımda CLI returned no result counts');
  const hits = [];
  const lines = run.text.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i++) {
    const hit = lines[i].match(/^\d+\. (\d+\.\d+)  (.+)$/u);
    if (!hit) continue;
    const [, score, path] = hit;
    const detail = lines[i + 1]?.match(/^   eşleşen: (.*?) · (.*)$/u);
    hits.push({ score: Number(score), path, matched: detail?.[1].split(', ') ?? [], snippet: detail?.[2] ?? '' });
  }
  return { ms: run.ms, documents: Number(counts[1]), eligible: Number(counts[2]), matches: Number(counts[3]), hits };
}

function resultBlood(test, refresh, directory = snapshot, index = cache) {
  const args = [directory, index, test.query, ...filterArgs(test)];
  if (refresh) args.push('--refresh');
  const run = execute(resolve(bloodExe), args);
  return { ms: run.ms, ...JSON.parse(run.text) };
}

function compare(node, blood) {
  const sets = new Set(node.hits.map(hit => hit.path));
  const byPath = new Map(blood.hits.map(hit => [hit.path, hit]));
  return {
    sameCounts: ['documents', 'eligible', 'matches'].every(key => node[key] === blood[key]),
    sameOrder: node.hits.length === blood.hits.length &&
      node.hits.every((hit, index) => hit.path === blood.hits[index].path),
    overlap: blood.hits.filter(hit => sets.has(hit.path)).length,
    differentScores: node.hits.filter(hit => byPath.has(hit.path) &&
      Number(byPath.get(hit.path).score.toFixed(2)) !== hit.score).length,
    differentSnippets: node.hits.filter(hit => byPath.has(hit.path) &&
      byPath.get(hit.path).snippet !== hit.snippet).length,
    differentMatchedRoots: node.hits.filter(hit => byPath.has(hit.path) &&
      JSON.stringify(byPath.get(hit.path).matched) !== JSON.stringify(hit.matched)).length,
  };
}

function median(times) {
  const sorted = times.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Number(((sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2).toFixed(1));
}

function pair(query, refresh, reverse) {
  if (reverse) {
    const blood = resultBlood(query, refresh);
    return { blood, node: resultNode(query, refresh) };
  }
  const node = resultNode(query, refresh);
  return { node, blood: resultBlood(query, refresh) };
}

function verifyCache(workspace) {
  const fixture = join(workspace, 'index-test');
  const index = join(workspace, 'index-test.json');
  mkdirSync(fixture);
  const first = join(fixture, 'a.md');
  const second = join(fixture, 'b.md');
  const query = () => JSON.parse(execute(resolve(bloodExe), [fixture, index, 'kedi']).text);

  writeFileSync(first, 'kedi');
  writeFileSync(second, 'kedi kedi');
  assert.equal(query().matches, 2);
  writeFileSync(first, 'köpekler');
  assert.deepEqual(query().hits.map(hit => hit.path), ['b.md']);
  writeFileSync(index, 'corrupt index');
  assert.deepEqual(query().hits.map(hit => hit.path), ['b.md']);
  unlinkSync(second);
  const afterDelete = query();
  assert.equal(afterDelete.documents, 1);
  assert.equal(afterDelete.matches, 0);
}

function verifyParity(workspace) {
  const fixture = join(workspace, 'parity-test');
  const index = join(workspace, 'parity-test.json');
  mkdirSync(fixture);
  mkdirSync(join(fixture, 'projeler'));
  writeFileSync(join(fixture, 'beyin.json'), '{"bicim":1}');
  writeFileSync(join(fixture, 'projeler', 'demo.md'),
    '---\ntur: proje\n---\n# Deneme Başlığı\n\n## Repo\n- [repo](https://example.org/farkli-ad)\n\nkedi\n');
  writeFileSync(join(fixture, 'projeler', 'ikinci.md'),
    '---\ntur: proje\n---\n# Ortak Başlık\n\nkedi\n');
  writeFileSync(join(fixture, 'projeler', 'ucuncu.md'),
    '---\ntur: proje\n---\n# Ortak Başlık\n\nkedi\n');
  const tieNames = ['ç', 'c', 'I-1', 'ı-2', 'İ-3', 'i-4', 'ş-a', 's-a'];
  for (const name of tieNames) {
    writeFileSync(join(fixture, name + '.md'), [
      '---', 'tur: "oturum"', 'projeler:', '  - "demo"', '---',
      '> **Kedi** [bağlantı](./a.md) ![görsel](asset.png)',
    ].join('\r\n'));
  }
  writeFileSync(join(fixture, 'repo-fallback.md'), '---\ntur: karar\nrepolar: [demo]\n---\nkedi');
  writeFileSync(join(fixture, 'disari.md'), '---\ntur: oturum\nprojeler: [demo, ikinci]\n---\nkedi');
  const ties = resultBlood({ query: 'kedi', project: 'demo', kind: 'oturum' }, false, fixture, index);
  assert.equal(ties.hits.length, tieNames.length);
  assert.ok(ties.hits.every(hit => hit.score === ties.hits[0].score));
  const cases = [
    { query: 'kedi', limit: 20 },
    { query: 'kedi', project: 'Deneme Başlığı', kind: 'OTURUM' },
    { query: 'kedi', project: 'farkli-ad' },
    { query: 'kedi', project: 'Ortak Başlık' },
    { query: 'kedi', project: 'demo', kind: 'karar' },
  ];
  for (const test of cases) {
    const node = resultNode(test, false, fixture);
    const blood = resultBlood(test, false, fixture, index);
    const parity = compare(node, blood);
    assert.deepEqual(parity, {
      sameCounts: true, sameOrder: true, overlap: node.hits.length, differentScores: 0,
      differentSnippets: 0, differentMatchedRoots: 0,
    }, JSON.stringify(test));
  }
}

const workspace = mkdtempSync(join(tmpdir(), 'aklimda-search-'));
const snapshot = join(workspace, 'memory');
const cache = join(workspace, 'blood-index.json');
try {
  verifyCache(workspace);
  verifyParity(workspace);
  copyMarkdown(resolve(memory), snapshot);
  const warmup = pair(queries[0], true, false);
  const cold = Array.from({ length: repetitions }, (_, i) => pair(queries[0], true, i % 2 === 0));
  const warm = queries.map((test, index) => {
    const runs = Array.from({ length: repetitions }, (_, i) => pair(test, false, (index + i) % 2 === 0));
    const { node, blood } = runs[0];
    const comparison = compare(node, blood);
    return {
      ...test, nodeMatches: node.matches, bloodMatches: blood.matches, shown: node.hits.length,
      ...comparison,
      nodeMs: median(runs.map(run => run.node.ms)),
      bloodMs: median(runs.map(run => run.blood.ms)),
      nodeSamples: runs.map(run => run.node.ms),
      bloodSamples: runs.map(run => run.blood.ms),
    };
  });
  const rows = warm.map(({ nodeSamples, bloodSamples, ...row }) => row);
  console.log(JSON.stringify({
    repetitions,
    cacheCheck: 'changed and deleted notes, corrupt index',
    parityFixture: 'project aliases, case-insensitive type, Turkish ties and Markdown snippets',
    corpus: { documents: warmup.node.documents, nodeEligible: warmup.node.eligible, bloodEligible: warmup.blood.eligible },
    coldRefreshMedianMs: { query: queries[0].query, node: median(cold.map(run => run.node.ms)), blood: median(cold.map(run => run.blood.ms)) },
    warmMedianMs: { node: median(warm.flatMap(row => row.nodeSamples)), blood: median(warm.flatMap(row => row.bloodSamples)) },
    unfilteredMedianMs: {
      node: median(warm.slice(0, defaultQueries.length).flatMap(row => row.nodeSamples)),
      blood: median(warm.slice(0, defaultQueries.length).flatMap(row => row.bloodSamples)),
    },
    filteredMedianMs: {
      node: median(warm.slice(defaultQueries.length).flatMap(row => row.nodeSamples)),
      blood: median(warm.slice(defaultQueries.length).flatMap(row => row.bloodSamples)),
    },
    queries: rows,
  }, null, 2));
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
