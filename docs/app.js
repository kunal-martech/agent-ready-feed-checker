/* Agent-Ready Feed Checker UI. All feed-derived data is rendered with textContent only. No network use except same-origin sample files. */
(function () {
  'use strict';
  var FC = window.FeedCheck, RULES = window.ACP_FEED_RULES;
  var PAGE = 100;            // products rendered per page
  var FIX_ITEMS_SHOWN = 8;   // item ids shown per fix-list entry
  var SAMPLES = [
    { file: 'samples/openai-problems.csv', label: 'OpenAI feed with problems' },
    { file: 'samples/openai-clean.jsonl', label: 'Clean OpenAI feed (JSONL)' },
    { file: 'samples/shopify-export.csv', label: 'Shopify export' },
    { file: 'samples/woocommerce-export.csv', label: 'WooCommerce export' }
  ];

  var $ = function (id) { return document.getElementById(id); };
  var lastReport = null, shown = PAGE, sortKey = 'score', sortDir = 1, loadedName = '';

  function el(tag, props, children) {
    var e = document.createElement(tag), k;
    if (props) for (k in props) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'cls') e.className = props[k];
      else e.setAttribute(k, props[k]);
    }
    (children || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function safeHref(u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function sev(s) { return el('span', { cls: 'sev ' + s, text: s }); }

  if (!FC || !RULES) {
    $('status').textContent = 'The checker library failed to load (docs/lib/feedcheck.js is missing).';
    $('status').className = 'msg-error';
    $('check').disabled = true;
    return;
  }
  $('accessed').textContent = RULES.meta.accessed;

  /* ---- inputs ---- */
  function updateMappingOpts() {
    var s = $('source').value;
    var show = s === 'shopify' || s === 'woocommerce';
    if (s === 'auto') {
      var txt = $('feed-text').value;
      if (txt) {
        try {
          var p = FC.parseFeed(txt.slice(0, 20000), { format: $('format').value, filename: loadedName });
          var d = FC.detectSource(p.headers);
          show = d === 'shopify' || d === 'woocommerce';
        } catch (e) { /* ignore */ }
      }
    }
    $('mapping-opts').hidden = !show;
  }
  $('source').addEventListener('change', updateMappingOpts);
  $('format').addEventListener('change', updateMappingOpts);
  // update on input (debounced), not on 'change': 'change' fires on blur, so the layout shift
  // would move the Check button away from the user's first click
  var optsTimer = null;
  // typing or pasting replaces the loaded file, so the old filename must not drive format sniffing
  $('feed-text').addEventListener('input', function () {
    loadedName = ''; $('file-name').textContent = '';
    clearTimeout(optsTimer); optsTimer = setTimeout(updateMappingOpts, 250);
  });

  function readFile(f) {
    if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      $('feed-text').value = String(r.result);
      loadedName = f.name;
      $('file-name').textContent = 'Loaded ' + f.name + ' (' + Math.round(f.size / 1024) + ' KB).';
      if (String(r.result).indexOf('\uFFFD') >= 0) $('file-name').textContent += ' Warning: file is not valid UTF-8; the spec requires UTF-8.';
      updateMappingOpts();
    };
    r.onerror = function () { setStatus('Could not read that file.', true); };
    r.readAsText(f);
  }
  $('feed-file').addEventListener('change', function (e) { readFile(e.target.files[0]); });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) readFile(e.dataTransfer.files[0]); });

  function setStatus(msg, isErr) { var s = $('status'); s.textContent = msg; s.className = isErr ? 'msg-error' : 'hint'; }

  SAMPLES.forEach(function (s) {
    var b = el('button', { type: 'button', text: s.label });
    b.addEventListener('click', function () { loadSample(s); });
    $('samples').appendChild(b);
  });
  var SAMPLE_MSG = 'Sample buttons need the page served over http; paste or upload instead.';
  function loadSample(s) {
    setStatus('Loading sample...');
    if (typeof fetch !== 'function' || location.protocol === 'file:') {
      setStatus(SAMPLE_MSG, true);
      return;
    }
    fetch(s.file).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (t) {
      $('feed-text').value = t;
      loadedName = s.file;
      $('file-name').textContent = 'Loaded sample ' + s.file + '.';
      $('format').value = 'auto'; $('source').value = 'auto';
      updateMappingOpts();
      setStatus('Sample loaded. Press "Check feed".');
    }).catch(function () {
      setStatus(SAMPLE_MSG, true);
    });
  }

  $('clear').addEventListener('click', function () {
    $('feed-text').value = ''; $('feed-file').value = ''; $('file-name').textContent = '';
    loadedName = ''; lastReport = null; clear($('out')); setStatus(''); updateMappingOpts();
  });

  /* ---- run ---- */
  $('check').addEventListener('click', function () {
    var text = $('feed-text').value;
    if (!text.trim()) { setStatus('Paste or upload a feed first.', true); return; }
    setStatus('Checking...');
    setTimeout(function () {   // let the status paint before heavy work
      try {
        var opts = {
          format: $('format').value, filename: loadedName,
          storeUrl: $('store-url').value.trim(), currency: $('currency').value.trim().toUpperCase(),
          sellerName: $('seller-name').value.trim(),
          targetCountries: $('countries').value.split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean)
        };
        if (!opts.targetCountries.length) delete opts.targetCountries;
        if ($('source').value !== 'auto') opts.source = $('source').value;
        var rep = FC.analyze(text, opts);
        if (!rep.summary.products) {
          lastReport = null; clear($('out'));
          var pe0 = rep.parseErrors || [];
          setStatus('No products found in the feed.' + (pe0.length ? ' Parse errors: ' + pe0.slice(0, 5).map(function (e) { return 'line ' + e.line + ': ' + e.message; }).join('; ') + (pe0.length > 5 ? ' (and ' + (pe0.length - 5) + ' more)' : '') : ''), true);
          return;
        }
        rep.__badUtf8 = text.indexOf('\uFFFD') >= 0;
        lastReport = rep; shown = PAGE; sortKey = 'score'; sortDir = 1;
        render(rep);
        setStatus('Done.');
        $('results').focus();
      } catch (e) {
        setStatus('The check failed: ' + (e && e.message ? e.message : 'unknown error'), true);
      }
    }, 20);
  });

  /* ---- render ---- */
  function scoreBox(n, label, suffix) {
    return el('div', { cls: 'score' }, [el('div', { cls: 'n', text: String(n) + (suffix || '') }), el('div', { cls: 'l', text: label })]);
  }

  function render(rep) {
    var out = $('out'); clear(out);
    indexItems(rep);
    var s = rep.summary;

    var top = el('div', { cls: 'panel' });
    top.appendChild(el('h2', { text: 'Summary' }));
    var sc = el('div', { cls: 'scores' });
    sc.appendChild(scoreBox(s.overallScore, 'Overall score (this tool\'s heuristic, 0-100)'));
    sc.appendChild(scoreBox(s.specScore, 'Spec score: products with no spec errors', '%'));
    sc.appendChild(scoreBox(s.qualityScore, 'Quality score (heuristic, 0-100)'));
    top.appendChild(sc);
    top.appendChild(el('p', { cls: 'counts', text:
      plural(s.products, 'product') + ' checked; ' + s.specValidProducts + ' without spec errors. ' +
      plural(s.errors, 'spec error') + ', ' + plural(s.warnings, 'spec warning') + ', ' + plural(s.suggestions, 'quality suggestion') + '.' +
      (rep.source ? ' Source: ' + rep.source + '. Format: ' + (rep.format || (rep.mapping && rep.mapping.format) || 'detected') + '.' : '') }));
    var acts = el('p', { cls: 'row' });
    var b1 = el('button', { type: 'button', text: 'Download issues CSV' });
    b1.addEventListener('click', function () { download('feed-issues.csv', FC.issuesToCsv(rep), 'text/csv'); });
    var b2 = el('button', { type: 'button', text: 'Download report JSON' });
    b2.addEventListener('click', function () { download('feed-report.json', JSON.stringify(rep, null, 2), 'application/json'); });
    acts.appendChild(b1); acts.appendChild(b2);
    top.appendChild(acts);
    top.appendChild(el('p', { cls: 'note', text: 'Scoring: each product starts at 100, minus 25 per spec error, 5 per spec warning, 2 per quality suggestion (floor 0). This is not an OpenAI score and does not predict acceptance or ranking.' }));
    out.appendChild(top);

    if (rep.__badUtf8) out.appendChild(el('div', { cls: 'panel' }, [el('p', { cls: 'msg-error', role: 'alert', text: 'Warning: file is not valid UTF-8; the spec requires UTF-8.' })]));
    // parse errors
    if (rep.parseErrors && rep.parseErrors.length) {
      var pe = el('div', { cls: 'panel' }, [el('h2', { text: 'Parse errors (' + rep.parseErrors.length + ')' }),
        el('p', { cls: 'msg-error', text: plural(rep.parseErrors.length, 'row') + ' skipped because of parse errors.' })]);
      var ul = el('ul', { cls: 'plain' });
      rep.parseErrors.slice(0, 50).forEach(function (e) { ul.appendChild(el('li', { text: 'Line ' + e.line + ': ' + e.message })); });
      pe.appendChild(ul);
      if (rep.parseErrors.length > 50) pe.appendChild(el('p', { cls: 'note', text: 'Showing the first 50.' }));
      out.appendChild(pe);
    }

    // mapping notes
    var mp = rep.mapping;
    if (mp && ((mp.notes && mp.notes.length) || (mp.unmappedColumns && mp.unmappedColumns.length))) {
      var mpn = el('div', { cls: 'panel' }, [el('h2', { text: 'Mapping notes' })]);
      if (mp.notes && mp.notes.length) {
        var nl = el('ul', { cls: 'plain' });
        mp.notes.forEach(function (n) { nl.appendChild(el('li', { text: n })); });
        mpn.appendChild(nl);
      }
      if (mp.unmappedColumns && mp.unmappedColumns.length) {
        mpn.appendChild(el('p', { cls: 'note', text: 'Columns not used by the checker: ' + mp.unmappedColumns.join(', ') }));
      }
      out.appendChild(mpn);
    }

    // fix list, split in two parts
    var specFix = rep.fixList.filter(function (f) { return f.category === 'spec'; });
    var qualFix = rep.fixList.filter(function (f) { return f.category !== 'spec'; });
    out.appendChild(fixPart('spec', 'Spec errors & warnings (from OpenAI\'s published schema)',
      'These come from the schema page (accessed ' + RULES.meta.accessed + '). Errors mean a required value is missing or unusable. Warnings mean a value will probably be ignored or goes against stated guidance.', specFix));
    out.appendChild(fixPart('quality', 'Quality suggestions (this tool\'s heuristics)',
      'These are NOT spec rules. They are this tool\'s opinions about what may help AI shopping agents understand a product. Ignore any that do not fit your catalogue.', qualFix));

    // per-product table
    out.appendChild(el('div', { cls: 'panel', id: 'products-panel' }));
    renderProducts();
  }

  function fixPart(cat, title, intro, list) {
    var sec = el('section', { cls: 'part ' + cat });
    sec.appendChild(el('h2', { text: title }));
    sec.appendChild(el('p', { cls: 'note', text: intro }));
    if (!list.length) { sec.appendChild(el('p', { text: 'Nothing found.' })); return sec; }
    sec.appendChild(el('h3', { text: 'Fix list, most important first' }));
    list.forEach(function (f) {
      var box = el('div', { cls: 'fix' });
      var head = el('p', null, [sev(f.severity), ' ', el('strong', { text: ' ' + f.message }), ' ']);
      head.appendChild(el('span', { cls: 'note', text: '(' + f.code + (f.field ? ', field ' + f.field : '') + '; ' + plural(f.count, 'occurrence') + ')' }));
      box.appendChild(head);
      if (f.fix) box.appendChild(el('p', null, [el('strong', { text: 'Fix: ' }), f.fix]));
      var ids = (itemsByKey[f.code + '|' + f.field] || []);
      if (ids.length) {
        var more = ids.length > FIX_ITEMS_SHOWN ? ' and ' + (ids.length - FIX_ITEMS_SHOWN) + ' more' : '';
        box.appendChild(el('p', { cls: 'items', text: 'Affected: ' + ids.slice(0, FIX_ITEMS_SHOWN).join(', ') + more }));
      }
      if (cat === 'spec') {
        var ref = f.specRef || refFor(f.code, f.field);
        var href = safeHref(ref);
        if (href) box.appendChild(el('p', null, [el('a', { href: href, rel: 'noopener noreferrer', target: '_blank', text: 'Spec reference' })]));
      }
      sec.appendChild(box);
    });
    return sec;
  }
  function refFor(code, field) {
    var iss = lastReport && lastReport.issues;
    if (!iss) return null;
    if (!refFor.cache || refFor.report !== lastReport) {
      refFor.cache = {}; refFor.report = lastReport;
      iss.forEach(function (i) { var k = i.code + '|' + i.field; if (i.specRef && !refFor.cache[k]) refFor.cache[k] = i.specRef; });
    }
    return refFor.cache[code + '|' + field] || null;
  }
  var itemsByKey = {};
  function indexItems(rep) {
    itemsByKey = {};
    var seen = {};
    rep.issues.forEach(function (is) {
      var key = is.code + '|' + is.field, label = is.item_id ? String(is.item_id) : 'row ' + is.row, sk = key + '\u0000' + label;
      if (seen[sk]) return;
      seen[sk] = 1; (itemsByKey[key] = itemsByKey[key] || []).push(label);
    });
  }

  /* ---- product table ---- */
  var COLS = [
    { k: 'row', l: 'Row', num: true }, { k: 'item_id', l: 'Item ID' }, { k: 'title', l: 'Title' },
    { k: 'score', l: 'Score', num: true }, { k: 'errors', l: 'Errors', num: true },
    { k: 'warnings', l: 'Warnings', num: true }, { k: 'suggestions', l: 'Suggestions', num: true }
  ];
  function sortedProducts() {
    var arr = lastReport.products.slice();
    arr.sort(function (a, b) {
      var x = a[sortKey], y = b[sortKey];
      if (typeof x === 'string' || typeof y === 'string') { x = String(x == null ? '' : x).toLowerCase(); y = String(y == null ? '' : y).toLowerCase(); }
      var c = x < y ? -1 : x > y ? 1 : 0;
      if (c === 0) c = a.row - b.row;
      return c * sortDir;
    });
    return arr;
  }
  var issuesByRow = null;
  function indexIssues() {
    issuesByRow = {};
    lastReport.issues.forEach(function (i) { (issuesByRow[i.row] = issuesByRow[i.row] || []).push(i); });
  }
  function renderProducts() {
    var panel = $('products-panel'); clear(panel);
    var prods = lastReport.products;
    panel.appendChild(el('h2', { text: 'Per-product results' }));
    if (!prods.length) { panel.appendChild(el('p', { text: 'No products found in the feed.' })); return; }
    if (!issuesByRow) indexIssues();
    var arr = sortedProducts();
    var wrap = el('div', { cls: 'tablewrap' });
    var tbl = el('table');
    tbl.appendChild(el('caption', { cls: 'visually-hidden', text: 'Products, sortable by column. Default: lowest score first.' }));
    var trh = el('tr');
    trh.appendChild(el('th', { scope: 'col', text: 'Details' }));
    COLS.forEach(function (c) {
      var th = el('th', { scope: 'col', cls: c.num ? 'num' : '' });
      if (sortKey === c.k) th.setAttribute('aria-sort', sortDir === 1 ? 'ascending' : 'descending');
      var b = el('button', { type: 'button', text: c.l + (sortKey === c.k ? (sortDir === 1 ? ' (asc)' : ' (desc)') : '') });
      b.addEventListener('click', function () {
        if (sortKey === c.k) sortDir = -sortDir; else { sortKey = c.k; sortDir = (c.k === 'errors' || c.k === 'warnings' || c.k === 'suggestions') ? -1 : 1; }
        renderProducts();
      });
      th.appendChild(b); trh.appendChild(th);
    });
    tbl.appendChild(el('thead', null, [trh]));
    var tb = el('tbody');
    arr.slice(0, shown).forEach(function (p) { addProductRows(tb, p); });
    tbl.appendChild(tb); wrap.appendChild(tbl); panel.appendChild(wrap);
    panel.appendChild(el('p', { cls: 'note', text: 'Showing ' + Math.min(shown, arr.length) + ' of ' + arr.length + ' products.' }));
    if (shown < arr.length) {
      var m = el('button', { type: 'button', text: 'Show ' + Math.min(PAGE, arr.length - shown) + ' more' });
      m.addEventListener('click', function () { shown += PAGE; renderProducts(); });
      panel.appendChild(m);
    }
  }
  function addProductRows(tb, p) {
    var tr = el('tr');
    var detail = el('tr', { cls: 'detail', hidden: 'hidden' });
    var btn = el('button', { type: 'button', cls: 'exp', 'aria-expanded': 'false', text: 'Show' });
    btn.setAttribute('aria-label', 'Show issues for row ' + p.row);
    var total = p.errors + p.warnings + p.suggestions;
    btn.addEventListener('click', function () {
      var open = detail.hidden;
      if (open && !detail.firstChild) fillDetail(detail, p);
      detail.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', (open ? 'Hide' : 'Show') + ' issues for row ' + p.row);
    });
    var c0 = el('td'); if (total) c0.appendChild(btn); else c0.textContent = '-';
    tr.appendChild(c0);
    [String(p.row), p.item_id == null ? '' : String(p.item_id), p.title == null ? '' : String(p.title), String(p.score), String(p.errors), String(p.warnings), String(p.suggestions)]
      .forEach(function (v, i) { tr.appendChild(el('td', { cls: COLS[i].num ? 'num' : '', text: v })); });
    tb.appendChild(tr); tb.appendChild(detail);
  }
  function fillDetail(detail, p) {
    var td = el('td', { colspan: '8' });
    var list = (issuesByRow[p.row] || []).slice().sort(function (a, b) { return order(a.severity) - order(b.severity); });
    var ul = el('ul', { cls: 'plain' });
    list.forEach(function (i) {
      var li = el('li', null, [sev(i.severity), ' ', i.category === 'quality' ? '(heuristic) ' : '', i.field ? el('strong', { text: i.field + ': ' }) : null, i.message]);
      if (i.value !== undefined && i.value !== null && i.value !== '') li.appendChild(el('span', { cls: 'note', text: ' [value: ' + clip(String(i.value), 120) + ']' }));
      if (i.fix) li.appendChild(el('div', { cls: 'note', text: 'Fix: ' + i.fix }));
      var href = safeHref(i.specRef);
      if (href) li.appendChild(el('a', { href: href, rel: 'noopener noreferrer', target: '_blank', text: 'Spec reference' }));
      ul.appendChild(li);
    });
    td.appendChild(ul); detail.appendChild(td);
  }
  function order(s) { return s === 'error' ? 0 : s === 'warning' ? 1 : 2; }
  function clip(s, n) { return s.length > n ? s.slice(0, n) + '...' : s; }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // reset cached index when a new report renders
  var origRender = render;
  render = function (rep) { issuesByRow = null; origRender(rep); };
})();
