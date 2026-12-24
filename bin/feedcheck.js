#!/usr/bin/env node
'use strict';
var fs = require('fs');
var path = require('path');
var FC = require('../docs/lib/feedcheck.js');

var USAGE = [
  'Usage: feedcheck [options] [file]',
  '',
  'Checks a product feed against OpenAI\'s published product feed schema.',
  'Reads FILE, or stdin when FILE is omitted or "-".',
  '',
  'Options:',
  '  --format <auto|csv|tsv|json|jsonl>  File format (default auto)',
  '  --source <auto|openai|shopify|woocommerce>  Feed source (default auto-detect)',
  '  --store-url <url>     Store URL (Shopify/WooCommerce exports)',
  '  --currency <code>     ISO currency code, e.g. USD (Shopify/WooCommerce exports)',
  '  --seller <name>       Seller name (Shopify/WooCommerce exports)',
  '  --countries <list>    Comma-separated target countries (default US)',
  '  --json                Print the full report as JSON',
  '  --csv <out.csv>       Write all issues to a CSV file',
  '  -h, --help            Show this help',
  '  -v, --version         Show the version',
  '',
  'Exit codes: 0 no spec errors, 1 spec errors or skipped rows, 2 bad input or usage.'
].join('\n');

function die(msg) { process.stderr.write('feedcheck: ' + msg + '\n'); process.exit(2); }
function clean(s) { return String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u009b]/g, '?'); }

var args = process.argv.slice(2), o = {}, file = null, json = false, csvOut = null;
for (var i = 0; i < args.length; i++) {
  var a = args[i], val;
  function next() { if (i + 1 >= args.length) die('option ' + a + ' needs a value'); return args[++i]; }
  if (a === '-h' || a === '--help') { process.stdout.write(USAGE + '\n'); process.exit(0); }
  else if (a === '-v' || a === '--version') { process.stdout.write(FC.VERSION + '\n'); process.exit(0); }
  else if (a === '--json') json = true;
  else if (a === '--format') o.format = next();
  else if (a === '--source') o.source = next();
  else if (a === '--store-url') o.storeUrl = next();
  else if (a === '--currency') { o.currency = next().toUpperCase(); if (!/^[A-Z]{3}$/.test(o.currency)) die('invalid --currency ' + o.currency + ' (use a 3-letter ISO code such as USD)\n\n' + USAGE); }
  else if (a === '--seller') o.sellerName = next();
  else if (a === '--countries') o.targetCountries = next().split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
  else if (a === '--csv') csvOut = next();
  else if (a === '-' ) file = '-';
  else if (a.charAt(0) === '-') die('unknown option ' + a + '\n\n' + USAGE);
  else if (file) die('only one input file is allowed');
  else file = a;
}
if (o.format && ['auto', 'csv', 'tsv', 'json', 'jsonl'].indexOf(o.format) < 0) die('invalid --format ' + o.format);
if (o.source && ['auto', 'openai', 'shopify', 'woocommerce'].indexOf(o.source) < 0) die('invalid --source ' + o.source);

var text, buf;
try {
  if (file && file !== '-') { o.filename = file; buf = fs.readFileSync(file); }
  else {
    if (process.stdin.isTTY) die('no input file and stdin is a terminal\n\n' + USAGE);
    buf = fs.readFileSync(0);
  }
  text = buf.toString('utf8');
} catch (e) { die('cannot read input: ' + e.message); }
var notUtf8 = text.indexOf('\uFFFD') >= 0;
if (notUtf8) process.stderr.write('feedcheck: warning: file is not valid UTF-8; the spec requires UTF-8\n');

var rep;
try { rep = FC.analyze(text, o); } catch (e) { die('cannot parse input: ' + e.message); }
if (!rep.summary.products) {
  die('no products found' + (rep.parseErrors.length ? ' (' + clean(rep.parseErrors[0].message) + ')' : ''));
}

if (csvOut) {
  try { fs.writeFileSync(csvOut, FC.issuesToCsv(rep)); } catch (e) { die('cannot write ' + csvOut + ': ' + e.message); }
}

var skipped = rep.parseErrors.length;
// Affected items per code|field, as "id (row N)" or "row N" when the item_id is empty.
var itemsByKey = {};
rep.issues.forEach(function (is) {
  var key = is.code + '|' + is.field, l = itemsByKey[key] = itemsByKey[key] || { seen: {}, list: [] };
  var label = (is.item_id ? is.item_id + ' (row ' + is.row + ')' : 'row ' + is.row);
  if (!l.seen[label] && l.list.length < 1000) { l.seen[label] = 1; l.list.push(label); }
});

var outText;
if (json) {
  outText = JSON.stringify(rep, null, 2) + '\n';
} else {
  var s = rep.summary, out = [];
  out.push('Agent-Ready Feed Checker ' + FC.VERSION + ' - OpenAI product feed schema (accessed ' + rep.meta.rulesAccessed + ')');
  out.push('Source: ' + rep.source + ', format: ' + rep.format + ', products: ' + s.products);
  out.push('Overall score ' + s.overallScore + '/100 | spec score ' + s.specScore + '% | quality score ' + s.qualityScore + '/100  (this tool\'s heuristic, not an OpenAI rating)');
  out.push(s.errors + ' spec errors, ' + s.warnings + ' spec warnings, ' + s.suggestions + ' quality suggestions (heuristics, not spec rules)');
  if (notUtf8) out.push('WARNING: file is not valid UTF-8; the spec requires UTF-8');
  if (skipped) out.push('WARNING: ' + skipped + ' row' + (skipped === 1 ? '' : 's') + ' skipped because of parse errors');
  if (skipped) {
    out.push('', 'Parse errors:');
    rep.parseErrors.slice(0, 10).forEach(function (e) { out.push('  line ' + e.line + ': ' + clean(e.message)); });
  }
  if (rep.mapping.notes.length) { out.push('', 'Mapping notes:'); rep.mapping.notes.forEach(function (n) { out.push('  - ' + clean(n)); }); }
  [['spec', 'Spec errors and warnings'], ['quality', 'Quality suggestions (heuristics)']].forEach(function (g) {
    var list = rep.fixList.filter(function (f) { return f.category === g[0]; });
    if (!list.length) return;
    out.push('', g[1] + ':');
    list.forEach(function (f) {
      var items = (itemsByKey[f.code + '|' + f.field] || { list: [] }).list.map(clean);
      out.push('  [' + f.severity + '] ' + f.code + (f.field ? ' (' + f.field + ')' : '') + ' x' + f.count + ': ' + clean(f.message));
      if (f.fix) out.push('      fix: ' + clean(f.fix));
      out.push('      items: ' + items.slice(0, 5).join(', ') + (items.length > 5 ? ' and ' + (items.length - 5) + ' more' : ''));
    });
  });
  if (csvOut) out.push('', 'Issues written to ' + csvOut);
  outText = out.join('\n') + '\n';
}
// Do not call process.exit() here: it can truncate piped stdout. Let the event loop drain.
process.exitCode = (rep.summary.errors > 0 || skipped > 0) ? 1 : 0;
process.stdout.write(outText);
