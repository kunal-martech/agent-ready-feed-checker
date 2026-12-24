'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const BIN = path.join(__dirname, '..', 'bin', 'feedcheck.js');
const HEAD = 'item_id,title,description,url,brand,seller_name,image_url,availability,price,target_countries';

function tmp(name, content) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-'));
  const f = path.join(d, name);
  fs.writeFileSync(f, content);
  return f;
}
function row(id, n) {
  return [id, 'Mug ' + n, 'A dishwasher-safe ceramic mug with a comfortable handle, glazed inside and out, holding 350 mL.',
    'https://example.com/p/' + n, 'Northline', 'Northline Home', 'https://example.com/i/' + n + '.jpg', 'in_stock', '18.00 USD', 'US'].join(',');
}
function run(args, input) { return spawnSync('node', [BIN].concat(args), { input, encoding: 'utf8', maxBuffer: 1 << 28 }); }

test('--json to a pipe is not truncated (300 products)', async () => {
  const lines = [HEAD];
  for (let i = 0; i < 300; i++) lines.push(row('SKU-' + i, i));
  const f = tmp('big.csv', lines.join('\n') + '\n');
  const out = await new Promise((resolve, reject) => {
    const c = spawn('node', [BIN, '--json', f], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    c.stdout.on('data', (d) => { chunks.push(d); });
    c.on('error', reject);
    c.on('close', (code) => resolve({ code, text: Buffer.concat(chunks).toString('utf8') }));
  });
  assert.ok(out.text.length > 65536, 'output should exceed pipe buffer, was ' + out.text.length);
  const rep = JSON.parse(out.text);
  assert.strictEqual(rep.summary.products, 300);
  assert.strictEqual(rep.products.length, 300);
});

test('parse errors: summary line and exit 1 even without spec errors', () => {
  const f = tmp('pe.csv', [HEAD, row('SKU-1', 1), 'SKU-2,"unterminated'].join('\n') + '\n');
  const r = run([f]);
  assert.match(r.stdout, /\d+ rows? skipped because of parse errors/);
  assert.strictEqual(r.status, 1);
});

test('non-UTF-8 input warns', () => {
  const buf = Buffer.concat([Buffer.from(HEAD + '\n'), Buffer.from(row('SKU-1', 1).replace('Mug 1', 'Caf'), 'utf8'), Buffer.from([0xe9]), Buffer.from('\n')]);
  const f = tmp('latin.csv', buf);
  const r = run([f]);
  assert.match(r.stderr, /not valid UTF-8; the spec requires UTF-8/);
  assert.match(r.stdout, /not valid UTF-8/);
});

test('empty item_id shows row N, and rows are printed', () => {
  const f = tmp('noid.csv', [HEAD, row('', 1).replace('Mug 1', 'Mug 1'), row('SKU-2', 2)].join('\n') + '\n');
  const r = run([f]);
  assert.match(r.stdout, /row 1/);
  assert.match(r.stdout, /SKU-2|row 2/);
});

test('--currency must be 3 letters (exit 2)', () => {
  const f = tmp('ok.csv', [HEAD, row('SKU-1', 1)].join('\n') + '\n');
  for (const bad of ['US', 'USDD', '12$']) {
    const r = run(['--currency', bad, f]);
    assert.strictEqual(r.status, 2, bad);
    assert.match(r.stderr, /--currency/);
  }
  assert.notStrictEqual(run(['--currency', 'usd', f]).status, 2);
});

test('UI source: textContent only, no innerHTML, input clears loadedName, sample message', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.js'), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
  assert.match(src, /addEventListener\('input', function \(\) \{\s*loadedName = ''/);
  assert.doesNotMatch(src, /\$\('feed-text'\)\.addEventListener\('change'/);
  assert.match(src, /Sample buttons need the page served over http; paste or upload instead/);
  assert.match(src, /refFor\(f\.code, f\.field\)/);
});
