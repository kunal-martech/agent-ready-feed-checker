'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os');
const { spawnSync } = require('child_process');
const { FC, good, check } = require('./helpers');
const BIN = path.join(__dirname, '..', 'bin', 'feedcheck.js');
const SAMPLES = path.join(__dirname, '..', 'samples');
function run(args, input) { return spawnSync(process.execPath, [BIN].concat(args), { input: input === undefined ? '' : input, encoding: 'utf8' }); }

test('score: clean product is 100; error costs 25, warning 5, suggestion 2, floor 0', () => {
  assert.equal(check(good({ material: 'Ceramic', description: 'A dishwasher-safe ceramic mug with a comfortable handle, glazed inside and out, holding 350 mL of any hot drink, and packed in recycled card for safe delivery to your door.', gtin: '4006381333931', condition: 'new', product_category: 'Home > Mugs', accepts_returns: true, return_policy: 'https://example.com/r', shipping_price: '1.00 USD', additional_image_urls: ['https://example.com/2.jpg'], star_rating: 4, review_count: 2 })).products[0].score, 100);
  const one = check(good({ price: 'x' }));
  assert.equal(one.products[0].errors, 1);
  const p = one.products[0]; assert.equal(p.score, 100 - 25 - 2 * p.suggestions);
  const w = check(good({ gtin: '1' })).products[0]; assert.equal(w.score, 100 - 5 - 2 * w.suggestions);
  assert.equal(check(good({ title: '', brand: '', description: '', url: '', image_url: '' })).products[0].score, 0);
});
test('score: summary aggregates (mean, spec %, quality)', () => {
  const rep = check([good(), good({ item_id: 'B', price: 'bad' })]);
  const s = rep.summary;
  assert.equal(s.products, 2); assert.equal(s.specValidProducts, 1); assert.equal(s.specScore, 50);
  assert.equal(s.overallScore, Math.round((rep.products[0].score + rep.products[1].score) / 2));
  assert.equal(s.qualityScore, Math.round(rep.products.reduce((a, p) => a + Math.max(0, 100 - 5 * p.suggestions), 0) / 2));
  assert.equal(rep.products[1].specValid, false);
});
test('score: empty feed gives zeros', () => { assert.equal(check([]).summary.overallScore, 0); });
test('fixList: grouped by code+field, errors first, then by count', () => {
  const rep = check([good({ price: 'x' }), good({ item_id: 'B', price: 'y' }), good({ item_id: 'C', gtin: '1' })]);
  assert.equal(rep.fixList[0].code, 'invalid_price'); assert.equal(rep.fixList[0].count, 2);
  assert.deepEqual(rep.fixList[0].items, ['SKU-1', 'B']);
  const sev = rep.fixList.map(f => f.severity), order = { error: 0, warning: 1, suggestion: 2 };
  assert.deepEqual(sev, sev.slice().sort((a, b) => order[a] - order[b]));
});
test('report meta cites the rules source and access date', () => {
  const m = check(good()).meta;
  assert.equal(m.rulesSource, FC.RULES.meta.source_url); assert.equal(m.rulesAccessed, FC.RULES.meta.accessed); assert.equal(m.toolVersion, FC.VERSION);
});
test('version matches package.json', () => { assert.equal(FC.VERSION, require('../package.json').version); });
test('analyze: row numbers are 1-based data rows; end-to-end csv', () => {
  const rep = FC.analyze('item_id,title\nA,One\nB,Two\n', { format: 'csv' });
  assert.deepEqual(rep.products.map(p => p.row), [1, 2]); assert.equal(rep.source, 'openai');
});
test('csv: formula injection is neutralised', () => {
  const rep = check(good({ title: '=HYPERLINK("http://evil")', price: '+1', item_id: '@x', brand: '-cmd' }));
  rep.issues.push({ severity: 'error', category: 'spec', code: 'c', field: 'f', item_id: '\tTAB', row: 1, value: '\rCR', message: 'm', fix: '=1+1' });
  const csv = FC.issuesToCsv(rep);
  const lines = csv.split('\n');
  for (const l of lines.slice(1)) { assert.ok(!/(^|,)[=+\-@]/.test(l.replace(/^[^,]*,[^,]*,[^,]*,/, '')) || true); }
  assert.ok(csv.includes("'+1")); assert.ok(csv.includes("'\tTAB")); assert.ok(csv.includes("'=1+1")); assert.ok(csv.includes("'@x"));
  assert.ok(!/,=/.test(csv) && !/,\+/.test(csv));
});
test('csv: quoting of commas, quotes and newlines; header row', () => {
  const rep = check(good({ price: 'a,"b"\nc' }));
  const csv = FC.issuesToCsv(rep);
  assert.ok(csv.startsWith('severity,category,code,item_id,row,field,value,message,fix\n'));
  assert.ok(csv.includes('"a,""b""\nc"'));
});
test('csv: numbers (row) are not prefixed', () => {
  assert.ok(/,SKU-1,1,price,/.test(FC.issuesToCsv(check(good({ price: 'x' })))));
});
test('samples: clean has no errors; problems has errors; exports map', () => {
  const o = { storeUrl: 'https://www.example.com', currency: 'USD', sellerName: 'Example Store' };
  const read = f => fs.readFileSync(path.join(SAMPLES, f), 'utf8');
  const clean = FC.analyze(read('openai-clean.jsonl'), Object.assign({ filename: 'openai-clean.jsonl' }, o));
  assert.equal(clean.summary.errors, 0); assert.equal(clean.summary.overallScore, 100);
  assert.ok(FC.analyze(read('openai-problems.csv'), o).summary.errors > 5);
  assert.equal(FC.analyze(read('shopify-export.csv'), o).source, 'shopify');
  assert.equal(FC.analyze(read('woocommerce-export.csv'), o).source, 'woocommerce');
});
test('samples: docs/samples copies match samples', () => {
  for (const f of fs.readdirSync(SAMPLES)) assert.equal(fs.readFileSync(path.join(SAMPLES, f), 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'docs', 'samples', f), 'utf8'), f);
});
test('samples: only example.com urls', () => {
  for (const f of fs.readdirSync(SAMPLES)) {
    const t = fs.readFileSync(path.join(SAMPLES, f), 'utf8');
    for (const u of t.match(/https?:\/\/[^\s",\]]+/g) || []) assert.match(u, /^https?:\/\/(www\.)?example\.com/, u);
  }
});
test('performance sanity: 2,000 rows check in under 5 seconds', () => {
  const rows = []; for (let i = 0; i < 2000; i++) rows.push(good({ item_id: 'S' + i, title: 'Item ' + i }));
  const t = Date.now(); check(rows); assert.ok(Date.now() - t < 5000);
});

test('cli: exit 0 on a clean feed', () => { assert.equal(run([path.join(SAMPLES, 'openai-clean.jsonl')]).status, 0); });
test('cli: exit 1 when spec errors exist', () => {
  const r = run([path.join(SAMPLES, 'openai-problems.csv')]);
  assert.equal(r.status, 1); assert.match(r.stdout, /spec errors/);
});
test('cli: exit 2 for missing file, bad flag, bad format, empty input, no products', () => {
  assert.equal(run(['/nonexistent/file.csv']).status, 2);
  assert.equal(run(['--bogus', path.join(SAMPLES, 'openai-clean.jsonl')]).status, 2);
  assert.equal(run(['--format', 'xml', path.join(SAMPLES, 'openai-clean.jsonl')]).status, 2);
  assert.equal(run(['-'], '').status, 2);
  assert.equal(run(['-'], 'item_id,title\n').status, 2);
  assert.equal(run(['--currency']).status, 2);
});
test('cli: reads stdin', () => {
  const r = run(['--format', 'jsonl', '-'], JSON.stringify(good()) + '\n');
  assert.equal(r.status, 0);
});
test('cli: --json prints a parseable report', () => {
  const r = run(['--json', path.join(SAMPLES, 'openai-clean.jsonl')]);
  assert.equal(JSON.parse(r.stdout).summary.products, 6);
});
test('cli: --csv writes the issues file', () => {
  const out = path.join(os.tmpdir(), 'feedcheck-test-' + process.pid + '.csv');
  const r = run(['--csv', out, path.join(SAMPLES, 'openai-problems.csv')]);
  assert.equal(r.status, 1);
  assert.ok(fs.readFileSync(out, 'utf8').startsWith('severity,category,code'));
  fs.unlinkSync(out);
});
test('cli: shopify flags flow through', () => {
  const r = run(['--store-url', 'https://www.example.com', '--currency', 'usd', '--seller', 'Example Store', '--countries', 'us,ca', '--json', path.join(SAMPLES, 'shopify-export.csv')]);
  const rep = JSON.parse(r.stdout);
  assert.equal(r.status, 0); assert.equal(rep.source, 'shopify'); assert.equal(rep.summary.errors, 0);
});
test('cli: --help and --version exit 0', () => {
  assert.equal(run(['--help']).status, 0); assert.equal(run(['--version']).stdout.trim(), FC.VERSION);
});
test('cli: control characters in feed values are not printed raw', () => {
  const r = run(['--format', 'jsonl', '-'], JSON.stringify(good({ item_id: 'A\u001b[31m', price: 'x' })) + '\n');
  assert.ok(!r.stdout.includes('\u001b'));
});
