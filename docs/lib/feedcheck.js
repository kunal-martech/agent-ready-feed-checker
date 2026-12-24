/*
 * feedcheck.js - parse, map and check a product feed against the OpenAI product feed schema
 * (rules in acp-feed-rules.js). UMD: window.FeedCheck in browsers, module.exports in Node.
 * Scores and "quality" suggestions are this tool's own heuristics, not OpenAI's.
 */
(function (root, factory) {
  var rules = (typeof module === 'object' && module.exports) ? require('./acp-feed-rules.js') : root.ACP_FEED_RULES;
  if (typeof module === 'object' && module.exports) module.exports = factory(rules);
  else root.FeedCheck = factory(rules);
})(typeof self !== 'undefined' ? self : this, function (RULES) {
  'use strict';

  var VERSION = '1.0.0';
  var F = RULES.fields, E = RULES.enums;

  /* ------------------------------------------------------------------ helpers */
  function isEmpty(v) {
    if (v === null || v === undefined) return true;
    if (typeof v === 'string') return v.trim() === '';
    if (Array.isArray(v)) return v.length === 0;
    return false;
  }
  function str(v) { return v === null || v === undefined ? '' : (typeof v === 'string' ? v : (typeof v === 'object' ? JSON.stringify(v) : String(v))); }
  function sv(v) { return str(v).trim(); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function nul() { return Object.create(null); }
  // set a possibly hostile key (such as __proto__) as an own data property
  function put(o, k, v) { Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true }); }
  var CURRENCIES = nul();
  ('USD EUR GBP JPY CAD AUD NZD CHF CNY HKD SGD INR MXN BRL ZAR SEK NOK DKK PLN CZK HUF ILS AED SAR QAR KWD BHD OMR JOD KRW TWD THB MYR IDR PHP VND TRY RON BGN UAH EGP NGN KES MAD COP CLP ARS PEN ISK TND').split(' ').forEach(function (c) { CURRENCIES[c] = 1; });

  /* ------------------------------------------------------------------ parsing */
  function stripBom(t) { return t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t; }

  function parseDelimited(text, delim) {
    var rows = [], errors = [], row = [], cell = '', i = 0, n = text.length, line = 1, rowLine = 1;
    var inQ = false, cellStarted = false;
    var D = delim.charCodeAt(0);
    function endCell() { row.push(cell); cell = ''; cellStarted = false; }
    function endRow() {
      endCell();
      var blank = row.length === 1 && row[0].trim() === '';
      if (!blank) rows.push({ cells: row, line: rowLine });
      row = [];
    }
    while (i < n) {
      var c = text.charCodeAt(i);
      if (inQ) {
        if (c === 34) {
          if (text.charCodeAt(i + 1) === 34) { cell += '"'; i += 2; continue; }
          inQ = false; i++;
          var nx = text.charCodeAt(i);
          if (i < n && nx !== D && nx !== 10 && nx !== 13) errors.push({ line: line, message: 'Unexpected character after closing quote' });
          continue;
        }
        if (c === 10) line++;
        cell += text[i]; i++; continue;
      }
      if (c === 34 && !cellStarted && cell === '') { inQ = true; cellStarted = true; i++; continue; }
      if (c === D) { endCell(); i++; continue; }
      if (c === 13 || c === 10) {
        if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
        i++; endRow(); line++; rowLine = line; continue;
      }
      cell += text[i]; cellStarted = true; i++;
    }
    if (inQ) errors.push({ line: rowLine, message: 'Unterminated quoted value at end of file' });
    if (cell !== '' || row.length) endRow();
    return { rows: rows, errors: errors };
  }

  function unionKeys(objs) {
    var seen = nul(), out = [];
    for (var i = 0; i < objs.length; i++) for (var k in objs[i]) if (has(objs[i], k) && !seen[k]) { seen[k] = 1; out.push(k); }
    return out;
  }

  function sniffFormat(text, filename) {
    var ext = /\.([a-z0-9]+)$/i.exec(filename || '');
    ext = ext ? ext[1].toLowerCase() : '';
    if (ext === 'csv') return 'csv';
    if (ext === 'tsv') return 'tsv';
    if (ext === 'jsonl' || ext === 'ndjson') return 'jsonl';
    if (ext === 'json') return 'json';
    var t = text.replace(/^\s+/, '');
    if (t[0] === '[') return 'json';
    if (t[0] === '{') {
      try { var o = JSON.parse(t); if (o && !Array.isArray(o) && (Array.isArray(o.products) || Array.isArray(o.items))) return 'json'; } catch (e) { /* jsonl */ }
      return 'jsonl';
    }
    var nl = t.search(/\r|\n/), head = nl < 0 ? t : t.slice(0, nl);
    var tabs = (head.match(/\t/g) || []).length, commas = (head.match(/,/g) || []).length;
    return tabs > commas ? 'tsv' : 'csv';
  }

  function parseFeed(text, opts) {
    opts = opts || {};
    text = stripBom(String(text === undefined || text === null ? '' : text));
    var fmt = opts.format && opts.format !== 'auto' ? opts.format : sniffFormat(text, opts.filename);
    var rows = [], errors = [], headers = [], hints = [];
    if (fmt === 'csv' || fmt === 'tsv') {
      var delim = fmt === 'tsv' ? '\t' : ',';
      var nl0 = text.search(/\r|\n/), head0 = nl0 < 0 ? text : text.slice(0, nl0);
      if (head0.indexOf(';') >= 0 && head0.indexOf(',') < 0 && head0.indexOf('\t') < 0) {
        delim = ';';
        hints.push('The header looks semicolon-separated; it was parsed with ";". Export as comma CSV for the upload.');
      }
      var res = parseDelimited(text, delim);
      errors = res.errors;
      if (res.rows.length) {
        var seen = nul();
        headers = res.rows[0].cells.map(function (h) { return h.trim(); });
        headers.forEach(function (h, idx) {
          if (seen[h]) errors.push({ line: res.rows[0].line, message: 'Duplicate column name "' + h + '"; the first one is used' });
          seen[h] = 1;
        });
        for (var r = 1; r < res.rows.length; r++) {
          var cells = res.rows[r].cells, o = {};
          if (cells.length > headers.length) errors.push({ line: res.rows[r].line, message: 'Row has ' + cells.length + ' cells but the header has ' + headers.length + '; extra cells ignored' });
          else if (cells.length < headers.length) errors.push({ line: res.rows[r].line, message: 'Row has ' + cells.length + ' cells but the header has ' + headers.length + '; missing cells were treated as empty' });
          for (var c = 0; c < headers.length; c++) if (headers[c] !== '' && !has(o, headers[c])) put(o, headers[c], c < cells.length ? cells[c] : '');
          rows.push(o);
        }
      }
    } else if (fmt === 'json') {
      var data;
      try { data = JSON.parse(text); } catch (e) {
        if (text.replace(/^\s+/, '')[0] === '{' && text.indexOf('\n') > 0) return parseFeed(text, { format: 'jsonl' });
        return { format: 'json', headers: [], rows: [], parseErrors: [{ line: 1, message: 'Invalid JSON: ' + e.message }] };
      }
      if (data && !Array.isArray(data)) data = Array.isArray(data.products) ? data.products : Array.isArray(data.items) ? data.items : null;
      if (!Array.isArray(data)) errors.push({ line: 1, message: 'JSON must be an array of objects (or an object with a products or items array)' });
      else data.forEach(function (o, idx) {
        if (o && typeof o === 'object' && !Array.isArray(o)) rows.push(o);
        else errors.push({ line: idx + 1, message: 'Item ' + (idx + 1) + ' is not an object; skipped' });
      });
      headers = unionKeys(rows);
    } else if (fmt === 'jsonl') {
      text.split(/\r\n|\n|\r/).forEach(function (ln, idx) {
        if (ln.trim() === '') return;
        try {
          var o = JSON.parse(ln);
          if (o && typeof o === 'object' && !Array.isArray(o)) rows.push(o);
          else errors.push({ line: idx + 1, message: 'Line is not a JSON object; skipped' });
        } catch (e) { errors.push({ line: idx + 1, message: 'Invalid JSON on this line; skipped' }); }
      });
      headers = unionKeys(rows);
    } else {
      throw new Error('Unknown format: ' + fmt);
    }
    return { format: fmt, headers: headers, rows: rows, parseErrors: errors, hints: hints };
  }

  /* --------------------------------------------------------- value validators */
  function validateGtin(s) {
    if (typeof s === 'number') s = String(s);
    if (typeof s !== 'string' || !/^\d+$/.test(s)) return false;
    var L = s.length;
    if (L !== 8 && L !== 12 && L !== 13 && L !== 14) return false;
    var sum = 0;
    for (var i = L - 2, w = 3; i >= 0; i--, w = 4 - w) sum += (s.charCodeAt(i) - 48) * w;
    return (10 - (sum % 10)) % 10 === s.charCodeAt(L - 1) - 48;
  }

  function parseMoney(s) {
    if (typeof s === 'number') return null; // a bare number has no currency
    if (typeof s !== 'string') return null;
    var m = /^(-?\d+(?:\.(\d+))?) ([A-Z]{3})$/.exec(s.trim());
    if (!m) return null;
    return { amount: parseFloat(m[1]), currency: m[3], decimals: m[2] ? m[2].length : 0 };
  }

  function isAbsUrl(s) {
    if (typeof s !== 'string' || /\s/.test(s)) return false;
    if (!/^https?:\/\/[^\/?#]+/i.test(s)) return false;
    try { var u = new URL(s); return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname; } catch (e) { return false; }
  }
  function isPrivateUrl(s) {
    var h;
    try { h = new URL(s).hostname.toLowerCase(); } catch (e) { return false; }
    if (h[0] === '[') return h === '[::1]' || h === '[::]' || /^\[(?:fc|fd|fe80)/.test(h);
    if (h === 'localhost' || /\.(?:localhost|local|internal|lan|home\.arpa)$/.test(h)) return true;
    var m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
    if (!m) return false;
    var a = +m[1], b = +m[2];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  function offerHasPrice(oid, priceStr) {
    var m = /^(-?\d+(?:\.\d+)?)/.exec(priceStr);
    if (!m) return false;
    var raw = m[1], forms = [raw], num = parseFloat(raw);
    if (String(num) !== raw) forms.push(String(num));
    if (raw.indexOf('.') >= 0) forms.push(raw.replace('.', ''));
    return forms.some(function (f) {
      var at = oid.indexOf(f);
      while (at >= 0) {
        var before = at > 0 ? oid.charAt(at - 1) : '', after = oid.charAt(at + f.length);
        if (!/\d/.test(before) && !/\d/.test(after) && !(f === raw.replace('.', '') && f.length < 3)) return true;
        at = oid.indexOf(f, at + 1);
      }
      return false;
    });
  }
  function isPlaceholder(v) { return RULES.placeholder_values.indexOf(sv(v).toLowerCase()) >= 0; }
  function boolState(v) {
    if (v === true || v === 'true') return true;
    if (v === false || v === 'false') return false;
    return null; // invalid
  }
  function posDecimal(v) { var s = sv(v); return /^\d+(\.\d+)?$/.test(s) && parseFloat(s) > 0; }
  function parseMap(v) {
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    if (typeof v === 'string') { try { var o = JSON.parse(v); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch (e) { /* no */ } }
    return null;
  }
  // linear scans (no backtracking regexes): a tag is "<" up to the next ">"
  function stripTags(s) {
    var out = '', i = 0, n = s.length;
    while (i < n) {
      var lt = s.indexOf('<', i);
      if (lt < 0) { out += s.slice(i); break; }
      var gt = s.indexOf('>', lt + 1);
      if (gt < 0) { out += s.slice(i); break; }
      out += s.slice(i, lt) + ' ';
      i = gt + 1;
    }
    return out;
  }
  function hasHtml(s) {
    var gt = -2, i = s.indexOf('<');
    while (i >= 0) {
      var c = s.charCodeAt(i + 1);
      if (c === 47) c = s.charCodeAt(i + 2);
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
        if (gt < i) gt = s.indexOf('>', i + 1);
        if (gt < 0) return false;
        return true;
      }
      i = s.indexOf('<', i + 1);
    }
    return false;
  }
  function stripHtml(s) {
    return stripTags(String(s || ''))
      .replace(/&nbsp;/gi, ' ').replace(/&quot;/gi, '"').replace(/&#0?39;/g, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ').trim();
  }
  function parseCountries(v) {
    if (Array.isArray(v)) return v.map(function (x) { return sv(x); });
    var s = sv(v);
    if (s[0] === '[') { try { var a = JSON.parse(s); if (Array.isArray(a)) return a.map(function (x) { return sv(x); }); } catch (e) { /* fall through */ } }
    return s.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
  }
  function urlList(v) {
    if (Array.isArray(v)) return v.map(sv).filter(Boolean);
    var s = sv(v);
    if (s[0] === '[') { try { var a = JSON.parse(s); if (Array.isArray(a)) return a.map(sv).filter(Boolean); } catch (e) { /* no */ } }
    return s === '' ? [] : s.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  }

  /* ------------------------------------------------------------ source detect */
  function detectSource(headers) {
    var h = {};
    (headers || []).forEach(function (x) { h[String(x).trim().toLowerCase()] = 1; });
    if (h['handle'] && (h['variant price'] || h['body (html)'] || h['option1 name'] || h['variant sku'])) return 'shopify';
    if ((h['regular price'] && h['name']) || h['in stock?'] || (h['type'] && h['name'] && h['sku'] && h['published'])) return 'woocommerce';
    return 'openai';
  }

  /* ------------------------------------------------------------------ mapping */
  var ALIAS_BY_NAME = nul();
  RULES.aliases.forEach(function (a) { ALIAS_BY_NAME[a.alias] = a; });

  function mapOpenAI(rows, notes) {
    var fieldNames = nul(), k;
    for (k in F) fieldNames[k] = 1;
    var unknown = nul(), aliasUsed = nul(), legacyUsed = false, out = [], recognised = false, gm = nul(), gmMapped = nul();
    rows.forEach(function (src, idx) {
      var o = { __row: idx + 1 }, lower = nul();
      for (var key in src) if (has(src, key)) {
        var lk = key.trim().toLowerCase();
        if (!has(lower, lk)) lower[lk] = src[key];
      }
      var both = [];
      for (var name in lower) {
        if (fieldNames[name]) { put(o, name, lower[name]); recognised = true; }
        else if (ALIAS_BY_NAME[name] || /^custom_variant[123]_(category|option)$/.test(name)) recognised = true;
        else if (name === 'link' || name === 'image_link') gm[name] = 1;
        else if (!ALIAS_BY_NAME[name] && !/^custom_variant[123]_(category|option)$/.test(name)) unknown[name] = 1;
      }
      RULES.aliases.forEach(function (a) {
        if (!has(lower, a.alias)) return;
        var av = lower[a.alias], cv = has(o, a.canonical) ? o[a.canonical] : undefined;
        if (!isEmpty(av) && !isEmpty(cv)) {
          both.push(a.alias + '/' + a.canonical);
          o[a.canonical] = a.winner === a.alias ? av : cv;
        } else if (!isEmpty(av)) { o[a.canonical] = av; aliasUsed[a.alias] = a.canonical; }
      });
      [['link', 'url'], ['image_link', 'image_url']].forEach(function (p) {
        if (has(lower, p[0]) && !isEmpty(lower[p[0]]) && isEmpty(o[p[1]])) { o[p[1]] = lower[p[0]]; aliasUsed[p[0]] = p[1]; gmMapped[p[0]] = 1; }
      });
      if (isEmpty(o.variant_dict)) {
        var vd = {}, any = false;
        for (var n = 1; n <= RULES.legacy_variant_pairs.max; n++) {
          var cat = lower['custom_variant' + n + '_category'], opt = lower['custom_variant' + n + '_option'];
          if (!isEmpty(cat) && !isEmpty(opt)) { put(vd, sv(cat), sv(opt)); any = true; }
        }
        if (any) { o.variant_dict = vd; legacyUsed = true; }
      }
      if (both.length) o.__aliasBoth = both;
      out.push(o);
    });
    Object.keys(aliasUsed).forEach(function (a) { notes.push('Column "' + a + '" was read as "' + aliasUsed[a] + '".'); });
    if (legacyUsed) notes.push('Legacy Custom_variantN_category/option columns were converted to variant_dict.');
    Object.keys(gm).forEach(function (c) { if (!gmMapped[c]) unknown[c] = 1; });
    if (gm.link || gm.image_link || aliasUsed.link || aliasUsed.image_link) notes.push('This looks like a Google Merchant feed (link, image_link). link was read as url and image_link as image_url; other Google columns (for example availability "in stock" with a space, id) may need conversion to the OpenAI spec.');
    if (rows.length && !recognised && !gm.link && !gm.image_link && !aliasUsed.link && !aliasUsed.image_link) notes.push('No recognised spec columns found (such as item_id, title, price, url). Check the header row, the delimiter and the file format.');
    return { rows: out, unmapped: Object.keys(unknown), used: null };
  }

  function lowerRow(src) { var o = nul(); for (var k in src) if (has(src, k)) { var l = k.trim().toLowerCase(); if (!has(o, l)) o[l] = src[k]; } return o; }
  function g(o, k) { return o[k] === undefined || o[k] === null ? '' : String(o[k]).trim(); }
  function numOk(s) { return /^\d+(\.\d+)?$/.test(s); }

  function moneyWith(amount, currency, ctx, label) {
    amount = String(amount || '').trim();
    if (amount === '') return '';
    if (currency && /^-?\d+(\.\d+)?$/.test(amount)) return amount + ' ' + currency;
    if (!currency) ctx.needCurrency = true;
    return amount;
  }

  function mapShopify(rows, opts, notes) {
    var ctx = { needCurrency: false };
    var currency = sv(opts.currency).toUpperCase();
    var store = sv(opts.storeUrl).replace(/\/+$/, '');
    var order = [], byHandle = nul(), prevHandle = '';
    rows.forEach(function (src, idx) {
      var r = lowerRow(src); r.__i = idx + 1;
      var h = g(r, 'handle') || prevHandle;
      if (!h) return;
      prevHandle = h;
      if (!byHandle[h]) { byHandle[h] = { handle: h, first: r, rows: [] }; order.push(h); }
      byHandle[h].rows.push(r);
    });
    var out = [], noSku = 0, htmlSeen = false, badGtin = 0, noInv = 0, drafts = 0, untracked = 0, unpub = 0, taxId = 0, weightMapped = false;
    var seller = sv(opts.sellerName);
    var countries = opts.targetCountries && opts.targetCountries.length ? opts.targetCountries : ['US'];
    order.forEach(function (h) {
      var p = byHandle[h], f = p.first;
      var variants = p.rows.filter(function (r, i) { return i === 0 || g(r, 'variant price') || g(r, 'variant sku') || g(r, 'option1 value'); });
      var images = [];
      p.rows.forEach(function (r) { var s = g(r, 'image src'); if (s && images.indexOf(s) < 0) images.push(s); });
      var status = g(f, 'status').toLowerCase();
      if (status === 'draft' || status === 'archived') drafts++;
      else if (!has(f, 'status') && has(f, 'published') && g(f, 'published').toLowerCase() === 'false') unpub++;
      var rawBody = g(f, 'body (html)');
      if (hasHtml(rawBody)) htmlSeen = true;
      var multi = variants.length > 1;
      variants.forEach(function (v, vi) {
        var o = { __row: f.__i };
        o.__row = v.__i;
        if (vi === 0) o.__row = f.__i;
        var sku = g(v, 'variant sku');
        if (!sku) { noSku++; o.item_id = h + '-' + (vi + 1); } else o.item_id = sku;
        var optVals = [], vdict = {};
        for (var n = 1; n <= 3; n++) {
          var nm = g(f, 'option' + n + ' name') || g(v, 'option' + n + ' name'), val = g(v, 'option' + n + ' value');
          if (nm && val && nm.toLowerCase() !== 'title' && val.toLowerCase() !== 'default title') { put(vdict, nm, val); optVals.push(val); }
        }
        var title = g(f, 'title');
        o.title = multi && optVals.length ? title + ' - ' + optVals.join(' / ') : title;
        if (multi) {
          o.group_id = h; o.listing_has_variations = true;
          if (Object.keys(vdict).length) o.variant_dict = vdict;
        }
        o.description = stripHtml(rawBody);
        o.brand = g(f, 'vendor');
        var price = g(v, 'variant price'), cmp = g(v, 'variant compare at price');
        if (numOk(cmp) && numOk(price) && parseFloat(cmp) > parseFloat(price)) {
          o.price = moneyWith(cmp, currency, ctx); o.sale_price = moneyWith(price, currency, ctx);
        } else o.price = moneyWith(price, currency, ctx);
        var bc = g(v, 'variant barcode').replace(/^'/, '');
        if (bc) { if (/^\d+$/.test(bc) && [8, 12, 13, 14].indexOf(bc.length) >= 0) o.gtin = bc; else badGtin++; }
        o.url = store ? store + '/products/' + h : '';
        var vimg = g(v, 'variant image');
        o.image_url = vimg || images[0] || '';
        var extra = images.filter(function (x) { return x !== o.image_url; });
        if (extra.length) o.additional_image_urls = extra;
        var qty = g(v, 'variant inventory qty'), pol = g(v, 'variant inventory policy').toLowerCase();
        if (g(v, 'variant inventory tracker') === '') { o.availability = 'in_stock'; untracked++; }
        else if (qty === '' || !/^-?\d+$/.test(qty)) { o.availability = 'unknown'; noInv++; }
        else if (parseInt(qty, 10) > 0) o.availability = 'in_stock';
        else if (pol === 'continue') o.availability = 'backorder';
        else if (pol === 'deny') o.availability = 'out_of_stock';
        else { o.availability = 'unknown'; noInv++; }
        var grams = g(v, 'variant grams');
        if (numOk(grams) && parseFloat(grams) > 0) { o.weight = grams; o.item_weight_unit = 'g'; weightMapped = true; }
        var rawCat = g(f, 'product category'), cat = rawCat || g(f, 'type');
        if (/^[a-z]{2}-\d/.test(rawCat)) { cat = ''; if (vi === 0) taxId++; }
        if (cat) o.product_category = cat;
        o.seller_name = seller;
        o.target_countries = countries;
        out.push(o);
      });
    });
    if (noSku) notes.push(noSku + ' variant(s) have no Variant SKU; item_id was generated as handle-number. Add real SKUs so IDs stay stable.');
    if (htmlSeen) notes.push('HTML was stripped from Body (HTML) to make plain-text descriptions.');
    if (badGtin) notes.push(badGtin + ' Variant Barcode value(s) are not digit-only 8/12/13/14-digit codes and were not mapped to gtin.');
    if (noInv) notes.push(noInv + ' variant(s) have no usable Variant Inventory Qty/Policy; availability was set to unknown.');
    if (untracked) notes.push(untracked + ' variant(s) have a blank Variant Inventory Tracker (or the column is missing), so inventory is not tracked; availability was set to in_stock.');
    if (drafts) notes.push(drafts + ' product(s) have Status draft or archived; they probably should not be in a feed.');
    if (unpub) notes.push(unpub + ' product(s) have Published = FALSE (older export, no Status column); they probably should not be in a feed.');
    if (taxId) notes.push(taxId + ' product(s) have a Product Category that is a taxonomy ID (such as aa-1-2), not a text path; product_category was left empty.');
    if (weightMapped) notes.push('Variant Grams is a shipping weight; the spec asks for the net product weight. Check the mapped weight.');
    if (!store) notes.push('No store URL given: url is empty. Set the store URL.');
    else notes.push('The Shopify export has no variant IDs, so url points at the product page without a selected variant.');
    if (ctx.needCurrency) notes.push('No currency given: prices have no currency code. Set the currency (for example USD).');
    if (!seller) notes.push('No seller name given: seller_name is empty. Set the seller name.');
    if (!(opts.targetCountries && opts.targetCountries.length)) notes.push('target_countries defaulted to ["US"].');
    var used = ['handle', 'title', 'body (html)', 'vendor', 'type', 'product category', 'status', 'published', 'variant inventory tracker', 'variant sku', 'variant price', 'variant compare at price', 'variant barcode', 'variant grams', 'variant inventory qty', 'variant inventory policy', 'image src', 'variant image', 'option1 name', 'option1 value', 'option2 name', 'option2 value', 'option3 name', 'option3 value'];
    return { rows: out, used: used };
  }

  function mapWoo(rows, opts, notes) {
    var ctx = { needCurrency: false };
    var currency = sv(opts.currency).toUpperCase();
    var store = sv(opts.storeUrl).replace(/\/+$/, '');
    var seller = sv(opts.sellerName);
    var countries = opts.targetCountries && opts.targetCountries.length ? opts.targetCountries : ['US'];
    var L = rows.map(function (s, i) { var r = lowerRow(s); r.__i = i + 1; return r; });
    var byId = nul(), bySku = nul();
    L.forEach(function (r) { var id = g(r, 'id'), sk = g(r, 'sku'); if (id) byId[id] = r; if (sk) bySku[sk] = r; });
    // unit detection from header names
    var wUnit = null, dUnit = null, badUnit = [];
    var heads = nul();
    L.forEach(function (r) { for (var k in r) heads[k] = 1; });
    var hk = Object.keys(heads);
    var wHead = null, lHead = null, wdHead = null, hHead = null;
    hk.forEach(function (k) {
      var m;
      if ((m = /^weight(?:\s*\(([^)]*)\))?$/.exec(k))) { wHead = k; wUnit = m[1] || null; }
      if ((m = /^length(?:\s*\(([^)]*)\))?$/.exec(k))) { lHead = k; dUnit = m[1] || dUnit; }
      if ((m = /^width(?:\s*\(([^)]*)\))?$/.exec(k))) { wdHead = k; dUnit = m[1] || dUnit; }
      if ((m = /^height(?:\s*\(([^)]*)\))?$/.exec(k))) { hHead = k; dUnit = m[1] || dUnit; }
    });
    if (wUnit) { wUnit = wUnit.trim().toLowerCase(); if (wUnit === 'lbs') wUnit = 'lb'; if (E.weight_unit.indexOf(wUnit) < 0) { badUnit.push('weight unit "' + wUnit + '"'); wUnit = null; } }
    if (dUnit) { dUnit = dUnit.trim().toLowerCase(); if (E.dimension_unit.indexOf(dUnit) < 0) { badUnit.push('dimension unit "' + dUnit + '"'); dUnit = null; } }
    var skippedParents = 0, skippedOther = 0, noSku = 0, orphans = 0, noBrand = true, noInv = 0, htmlSeen = false, unpubNote = nul(), dimSkipped = 0, weightMapped = false;
    var out = [];
    function isType(r, t) { return g(r, 'type').toLowerCase().indexOf(t) >= 0; }
    function parentOf(r) {
      var p = g(r, 'parent');
      if (!p) return null;
      if (/^id:/i.test(p)) return byId[p.slice(3).trim()] || null;
      return bySku[p] || byId[p] || null;
    }
    L.forEach(function (r) {
      if (isType(r, 'variable') && !isType(r, 'variation')) { skippedParents++; return; }
      if (isType(r, 'external') || isType(r, 'grouped')) { skippedOther++; return; }
      var pub = g(r, 'published');
      if (pub === '-1') unpubNote.draft = (unpubNote.draft || 0) + 1;
      else if (pub === '0') unpubNote.priv = (unpubNote.priv || 0) + 1;
      else if (pub === '2') unpubNote.pending = (unpubNote.pending || 0) + 1;
      var isVar = isType(r, 'variation'), par = isVar ? parentOf(r) : null;
      if (isVar && !par) orphans++;
      var o = { __row: r.__i };
      var sku = g(r, 'sku'), id = g(r, 'id');
      if (!sku) noSku++;
      o.item_id = sku || 'woo-' + id;
      var rawDesc = g(r, 'description'), rawShort = g(r, 'short description');
      if (hasHtml(rawDesc + rawShort)) htmlSeen = true;
      o.description = stripHtml(rawDesc) || stripHtml(rawShort) || (par ? (stripHtml(g(par, 'description')) || stripHtml(g(par, 'short description'))) : '');
      var name = g(r, 'name');
      var dict = {};
      if (isVar) {
        for (var n = 1; n <= 6; n++) {
          var an = g(r, 'attribute ' + n + ' name') || (par ? g(par, 'attribute ' + n + ' name') : ''), av = g(r, 'attribute ' + n + ' value(s)');
          if (an && av) put(dict, an, av);
        }
        var pn = par ? g(par, 'name') : '';
        o.title = name || (pn ? pn + (Object.keys(dict).length ? ' - ' + Object.keys(dict).map(function (k) { return dict[k]; }).join(', ') : '') : '');
        if (par) { o.group_id = g(par, 'sku') || 'woo-' + g(par, 'id'); o.listing_has_variations = true; if (Object.keys(dict).length) o.variant_dict = dict; }
      } else o.title = name;
      var reg = g(r, 'regular price'), sale = g(r, 'sale price');
      o.price = moneyWith(reg, currency, ctx);
      if (sale) o.sale_price = moneyWith(sale, currency, ctx);
      var inStock = g(r, 'in stock?'), back = g(r, 'backorders allowed?').toLowerCase();
      var backOk = back === '1' || back === 'notify' || back === 'yes' || back === 'true';
      if (inStock.toLowerCase() === 'backorder') o.availability = 'backorder';
      else if (inStock === '1') o.availability = 'in_stock';
      else if (inStock === '0') o.availability = backOk ? 'backorder' : 'out_of_stock';
      else { o.availability = 'unknown'; noInv++; }
      var imgs = (g(r, 'images') || (par ? g(par, 'images') : '')).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      o.image_url = imgs[0] || '';
      if (imgs.length > 1) o.additional_image_urls = imgs.slice(1);
      o.url = store && id ? store + '/?p=' + id : '';
      var brand = g(r, 'brands') || (par ? g(par, 'brands') : '');
      if (brand) { o.brand = brand; noBrand = false; } else o.brand = '';
      var cats = g(r, 'categories') || (par ? g(par, 'categories') : '');
      if (cats) o.product_category = cats.split(',')[0].trim();
      if (wHead && wUnit && g(r, wHead)) { o.weight = g(r, wHead); o.item_weight_unit = wUnit; weightMapped = true; }
      if (dUnit) {
        var dimPairs = [['length', lHead], ['width', wdHead], ['height', hHead]].filter(function (p) { return p[1] && g(r, p[1]); });
        if (dimPairs.length >= 2) {
          dimPairs.forEach(function (p) { o[p[0]] = g(r, p[1]); });
          o.dimensions_unit = dUnit;
        } else if (dimPairs.length === 1) dimSkipped++;
      }
      o.seller_name = seller;
      o.target_countries = countries;
      out.push(o);
    });
    if (skippedParents) notes.push(skippedParents + ' variable parent product(s) were not emitted (not purchasable); their variations were. Parents supply description, brand, category and images to variations.');
    if (skippedOther) notes.push(skippedOther + ' external/grouped product(s) were skipped.');
    if (orphans) notes.push(orphans + ' variation row(s) have no matching parent in the file; they are checked as standalone items.');
    if (noSku) notes.push(noSku + ' product(s) have no SKU; item_id was generated as woo-ID.');
    if (htmlSeen) notes.push('HTML was stripped from descriptions to make plain text.');
    if (noInv) notes.push(noInv + ' product(s) have no "In stock?" value; availability was set to unknown.');
    if (unpubNote.draft) notes.push(unpubNote.draft + ' product(s) have Published = -1 (draft); they probably should not be in a feed.');
    if (unpubNote.priv) notes.push(unpubNote.priv + ' product(s) have Published = 0 (private); they probably should not be in a feed.');
    if (unpubNote.pending) notes.push(unpubNote.pending + ' product(s) have Published = 2 (pending review); they probably should not be in a feed.');
    if (dimSkipped) notes.push(dimSkipped + ' product(s) have only one of Length/Width/Height; dimensions were not mapped (the spec needs at least two).');
    if (weightMapped) notes.push('WooCommerce Weight is a shipping weight; the spec asks for the net product weight. Check the mapped weight.');
    if (badUnit.length) notes.push('Not mapped (unit not in the spec list): ' + badUnit.join(', ') + '.');
    if (noBrand) notes.push('No Brands column or values found: brand is empty. Add brands (required by the spec).');
    notes.push('WooCommerce exports contain no permalinks; url uses ' + (store || 'STORE') + '/?p=ID, a WordPress fallback that may not redirect on every setup. Export permalinks if you can.');
    if (!store) notes.push('No store URL given: url is empty. Set the store URL.');
    if (ctx.needCurrency) notes.push('No currency given: prices have no currency code. Set the currency (for example USD).');
    if (!seller) notes.push('No seller name given: seller_name is empty. Set the seller name.');
    if (!(opts.targetCountries && opts.targetCountries.length)) notes.push('target_countries defaulted to ["US"].');
    var used = ['id', 'type', 'published', 'sku', 'name', 'description', 'short description', 'in stock?', 'backorders allowed?', 'sale price', 'regular price', 'categories', 'images', 'parent', 'brands', 'brand'];
    if (wHead) used.push(wHead); if (lHead) used.push(lHead); if (wdHead) used.push(wdHead); if (hHead) used.push(hHead);
    return { rows: out, used: used, usedRe: /^attribute \d+ (name|value\(s\))$/ };
  }

  function mapToSpec(rows, source, opts) {
    opts = opts || {};
    source = source || 'openai';
    var notes = [], res, unmapped = [];
    if (source === 'shopify') res = mapShopify(rows, opts, notes);
    else if (source === 'woocommerce') res = mapWoo(rows, opts, notes);
    else res = mapOpenAI(rows, notes);
    if (res.used) {
      var used = nul();
      res.used.forEach(function (u) { used[u] = 1; });
      unionKeys(rows).forEach(function (h) {
        var l = h.trim().toLowerCase();
        if (!used[l] && !(res.usedRe && res.usedRe.test(l))) unmapped.push(h);
      });
    } else unmapped = res.unmapped;
    if (unmapped.length) notes.push('Columns not used by the checker: ' + unmapped.join(', ') + '.');
    return { rows: res.rows, notes: notes, unmappedColumns: unmapped };
  }

  /* ------------------------------------------------------------------- checks */
  var APPAREL = /\b(?:apparel|clothing|clothes|shoes?|footwear|dress(?:es)?|shirts?|t-shirts?|jackets?|pants|jeans?|socks?|hats?)\b/i;
  var HOME = /\b(?:furniture|home|sofas?|chairs?|tables?|desks?|beds?|cabinets?|shel(?:f|ves))\b/i;
  var BAD_IMG_EXT = /\.(html?|php|pdf|txt)$/i;

  function checkFeed(rows, opts) {
    opts = opts || {};
    var issues = [], products = [], i, n = rows.length;
    var base = RULES.meta.source_url;
    var cur;

    function add(sev, cat, code, field, value, message, fix, section) {
      issues.push({
        severity: sev, category: cat, code: code, field: field || '', item_id: cur.item_id, row: cur.row,
        value: value === undefined || value === null ? '' : (typeof value === 'object' ? JSON.stringify(value) : value),
        message: message, fix: fix || '',
        specRef: cat === 'spec' ? base + '#' + (section || (field && F[field] ? F[field].section : 'basic-product-data')) : null
      });
      cur.counts[sev]++;
    }
    var err = function (code, field, value, msg, fix, sec) { add('error', 'spec', code, field, value, msg, fix, sec); };
    var warn = function (code, field, value, msg, fix, sec) { add('warning', 'spec', code, field, value, msg, fix, sec); };
    var sug = function (code, field, value, msg, fix) { add('suggestion', 'quality', code, field, value, msg, fix); };

    // pass 1: prepare, collect group/duplicate info
    var seenItem = nul(), seenOffer = nul(), groups = nul(), titleCount = nul(), curCount = nul(), prepared = [];
    for (i = 0; i < n; i++) {
      var r = rows[i];
      var p = { r: r, row: r.__row || i + 1, item_id: sv(r.item_id), counts: { error: 0, warning: 0, suggestion: 0 } };
      prepared.push(p);
      var mp = parseMoney(sv(r.price));
      p.money = mp;
      if (mp) curCount[mp.currency] = (curCount[mp.currency] || 0) + 1;
      var gid = sv(r.group_id);
      if (gid) (groups[gid] = groups[gid] || []).push(p);
      else { var tk = sv(r.brand).toLowerCase() + '|' + sv(r.title).toLowerCase().replace(/\s+/g, ' '); if (sv(r.title)) titleCount[tk] = (titleCount[tk] || 0) + 1; p.tk = tk; }
    }
    var topCur = null; Object.keys(curCount).forEach(function (c) { if (!topCur || curCount[c] > curCount[topCur]) topCur = c; });
    var multiCur = Object.keys(curCount).length > 1;
    var groupInfo = nul();
    Object.keys(groups).forEach(function (gid) {
      var members = groups[gid], info = { anyLhv: false, keys: null, combos: nul() };
      members.forEach(function (m) { if (boolState(m.r.listing_has_variations) === true) info.anyLhv = true; });
      groupInfo[gid] = info; info.size = members.length;
    });

    for (i = 0; i < n; i++) {
      cur = prepared[i];
      var r = cur.r, v;
      var itemId = cur.item_id;

      // required string fields
      ['item_id', 'title', 'description', 'brand', 'seller_name'].forEach(function (f) {
        v = r[f];
        if (isEmpty(v)) err('missing_required_field', f, '', 'Required field "' + f + '" is missing or empty.', 'Add a value for ' + f + ' on every row.');
        else if (isPlaceholder(v)) err('placeholder_required', f, sv(v), 'Required field "' + f + '" contains the placeholder "' + sv(v) + '".', 'Use a real value, not null, unknown, n/a or similar.');
      });
      // url / image_url
      ['url', 'image_url'].forEach(function (f) {
        v = r[f];
        if (isEmpty(v)) { err('missing_required_field', f, '', 'Required field "' + f + '" is missing or empty.', f === 'url' ? 'Add the public product page URL (set the store URL for Shopify/WooCommerce exports).' : 'Add a direct, public image URL.'); return; }
        var s = sv(v);
        if (!isAbsUrl(s)) { err('invalid_url', f, s, '"' + f + '" is not an absolute http(s) URL.', 'Use a full URL such as https://www.example.com/...'); return; }
        if (isPrivateUrl(s)) warn('url_not_public', f, s, '"' + f + '" points to a local or private address; it must be publicly accessible.', 'Use the public https URL.');
        if (/^http:/i.test(s)) warn('insecure_url', f, s, '"' + f + '" uses http; HTTPS is preferred.', 'Switch the URL to https.');
        if (f === 'image_url') {
          var path = s.split(/[?#]/)[0];
          if (BAD_IMG_EXT.test(path)) warn('image_not_direct', f, s, 'image_url ends in a non-image file type.', 'Link directly to a JPEG or PNG file.');
          else if (!/\.[a-z0-9]{2,5}$/i.test(path.replace(/\/+$/, ''))) sug('image_no_extension', f, s, 'image_url has no file extension, so it cannot be confirmed as a direct image.', 'Prefer a URL that ends in .jpg or .png if your host supports it.');
        }
      });
      // availability
      v = r.availability;
      if (isEmpty(v)) err('missing_required_field', 'availability', '', 'Required field "availability" is missing or empty.', 'Use one of: ' + E.availability.join(', ') + '.');
      else if (E.availability.indexOf(sv(v)) < 0) err('invalid_availability', 'availability', sv(v), 'availability "' + sv(v) + '" is not an accepted value.', 'Use exactly one of: ' + E.availability.join(', ') + ' (lowercase).');
      // price
      var priceM = null;
      v = r.price;
      if (isEmpty(v)) err('missing_required_field', 'price', '', 'Required field "price" is missing or empty.', 'Use the form 79.99 USD.');
      else {
        priceM = cur.money;
        if (!priceM) err('invalid_price', 'price', sv(v), 'price "' + sv(v) + '" is not in the form "amount CURRENCY".', 'Use a decimal amount, one space, and a 3-letter code, e.g. 79.99 USD (no thousands separators).');
        else if (priceM.amount <= 0) err('invalid_price', 'price', sv(v), 'price must be greater than zero.', 'Use a positive amount.');
        else if (!CURRENCIES[priceM.currency]) warn('unknown_currency', 'price', sv(v), 'Currency code "' + priceM.currency + '" is not a recognised ISO 4217 code.', 'Use a 3-letter ISO 4217 code such as USD.');
        else if (has(RULES.currency_minor_units, priceM.currency) && priceM.decimals > RULES.currency_minor_units[priceM.currency]) err('invalid_price', 'price', sv(v), 'price has more decimal places than ' + priceM.currency + ' permits (' + RULES.currency_minor_units[priceM.currency] + ').', 'Round the amount.');
      }
      // target countries
      v = r.target_countries;
      if (isEmpty(v)) err('missing_required_field', 'target_countries', '', 'Required field "target_countries" is missing or empty (empty does not mean worldwide).', 'Use ["US"] or US.');
      else {
        var cl = parseCountries(v), bad = cl.filter(function (c) { return !/^[A-Z]{2}$/.test(c); });
        if (!cl.length) err('missing_required_field', 'target_countries', '', 'Required field "target_countries" is empty.', 'Use ["US"] or US.');
        else if (bad.length) err('invalid_target_countries', 'target_countries', sv(v), 'target_countries has invalid code(s): ' + bad.join(', ') + '.', 'Use uppercase two-letter ISO 3166-1 codes.', 'geo-tagging');
        else {
          var out = cl.filter(function (c) { return RULES.countries_in_shared_format.indexOf(c) < 0; });
          if (out.length) warn('unsupported_country', 'target_countries', sv(v), 'Country code(s) outside the shared format (US, CA, MX): ' + out.join(', ') + '.', 'Standard uploads use ["US"].', 'geo-tagging');
        }
      }
      // duplicates
      if (itemId) {
        if (has(seenItem, itemId)) err('duplicate_item_id', 'item_id', itemId, 'item_id duplicates row ' + seenItem[itemId] + '.', 'Make every item_id unique within the feed.');
        else seenItem[itemId] = cur.row;
      }
      if (!isEmpty(r.offer_id)) {
        var oid = sv(r.offer_id);
        if (has(seenOffer, oid)) err('duplicate_offer_id', 'offer_id', oid, 'offer_id duplicates row ' + seenOffer[oid] + '.', 'Make every offer_id unique.', 'variants');
        else seenOffer[oid] = cur.row;
        if (priceM && offerHasPrice(oid, sv(r.price))) warn('offer_id_contains_price', 'offer_id', oid, 'offer_id contains the item price amount; offer_id should stay stable when the price changes.', 'Use an ID that does not encode the price.', 'variants');
      }
      // alias conflicts
      (r.__aliasBoth || []).forEach(function (pair) { warn('alias_conflict', pair.split('/')[0], '', 'Both "' + pair.replace('/', '" and "') + '" are present; one wins per the spec text.', 'Keep only the canonical column.', 'basic-product-data'); });

      // flags / booleans
      ['is_eligible_search', 'listing_has_variations', 'accepts_returns', 'accepts_exchanges', 'is_digital', 'is_ads_eligible', 'is_eligible_checkout'].forEach(function (f) {
        if (!isEmpty(r[f]) && boolState(r[f]) === null) warn('invalid_boolean', f, sv(r[f]), '"' + f + '" must be true or false (lowercase).', 'Use true or false.');
      });
      if (boolState(r.is_eligible_checkout) === true) {
        if (boolState(r.is_eligible_search) === false) warn('checkout_without_search', 'is_eligible_checkout', 'true', 'Checkout is enabled while search eligibility is false; checkout is disabled when search is off.', 'Set is_eligible_search to true or checkout to false.', 'checkout');
        ['seller_privacy_policy', 'seller_tos'].forEach(function (f) {
          if (isEmpty(r[f])) warn('checkout_missing_policy', f, '', '"' + f + '" is missing while checkout is enabled.', 'Add the URL.', 'checkout');
        });
      }
      // description / title
      var title = sv(r.title), desc = sv(r.description);
      if (title.length > F.title.soft_max_length) warn('title_too_long', 'title', title.length + ' chars', 'Title is over ' + F.title.soft_max_length + ' characters (spec: aim for at most).', 'Shorten the title.');
      if (desc.length > F.description.soft_max_length) warn('description_too_long', 'description', desc.length + ' chars', 'Description is over ' + F.description.soft_max_length + ' characters (spec: aim for at most).', 'Shorten the description.');
      if (hasHtml(desc)) warn('html_in_description', 'description', '', 'Description contains HTML; the spec asks for plain text.', 'Strip the tags.');
      // gtin
      if (!isEmpty(r.gtin) && !validateGtin(sv(r.gtin))) warn('invalid_gtin', 'gtin', sv(r.gtin), 'gtin "' + sv(r.gtin) + '" is not 8, 12, 13 or 14 digits with a valid check digit.', 'Fix the code or leave gtin empty. Do not use ISBN-10, spaces or dashes.');
      // optional placeholders
      ['mpn', 'product_category', 'material', 'color', 'size'].forEach(function (f) {
        if (!isEmpty(r[f]) && isPlaceholder(r[f])) warn('placeholder_optional', f, sv(r[f]), '"' + f + '" contains the placeholder "' + sv(r[f]) + '".', 'Leave it empty instead.');
      });
      // enums
      [['condition', E.condition], ['gender', E.gender], ['age_group', E.age_group], ['dimensions_unit', E.dimension_unit], ['item_weight_unit', E.weight_unit], ['size_system', E.size_system]].forEach(function (p) {
        if (!isEmpty(r[p[0]]) && p[1].indexOf(sv(r[p[0]])) < 0) warn('invalid_enum_value', p[0], sv(r[p[0]]), '"' + p[0] + '" value "' + sv(r[p[0]]) + '" is not accepted and will be ignored.', 'Use one of: ' + p[1].join(', ') + '.');
      });
      // sale price
      var saleM = null;
      if (!isEmpty(r.sale_price)) {
        saleM = parseMoney(sv(r.sale_price));
        if (!saleM || saleM.amount <= 0) warn('invalid_sale_price', 'sale_price', sv(r.sale_price), 'sale_price is not a positive "amount CURRENCY" value, so it will not be used.', 'Use the form 59.99 USD.');
        else if (priceM && saleM.currency !== priceM.currency) warn('sale_price_currency_mismatch', 'sale_price', sv(r.sale_price), 'sale_price currency differs from price.', 'Use the same currency.');
        else if (priceM && saleM.amount >= priceM.amount) warn('sale_price_not_lower', 'sale_price', sv(r.sale_price), 'sale_price is not lower than price, so it will not be used.', 'Make sale_price strictly lower, or remove it.');
      }
      // shipping
      if (!isEmpty(r.shipping_price)) {
        var sm = parseMoney(sv(r.shipping_price));
        if (!sm || sm.amount < 0) warn('invalid_shipping_price', 'shipping_price', sv(r.shipping_price), 'shipping_price must be a nonnegative "amount CURRENCY" value.', 'Use e.g. 5.00 USD (0.00 USD for free).');
        else if (priceM && sm.currency !== priceM.currency) warn('shipping_currency_mismatch', 'shipping_price', sv(r.shipping_price), 'shipping_price currency differs from price.', 'Use the same currency as price.');
      }
      if (!isEmpty(r.shipping)) {
        var sp = sv(r.shipping).split(':');
        if (sp.length !== 4 || !parseMoney(sp[3]) || parseMoney(sp[3]).amount < 0) warn('invalid_shipping', 'shipping', sv(r.shipping), 'shipping must be exactly country:region:service_class:price (keep the empty region).', 'Example: US::Standard:5.00 USD.');
        if (!isEmpty(r.shipping_price)) warn('shipping_both', 'shipping', '', 'Both shipping and shipping_price are set; send only one for the same charge.', 'Remove one.');
      }
      // returns
      if (!isEmpty(r.return_deadline_in_days)) {
        var rd = sv(r.return_deadline_in_days);
        if (!/^[1-9]\d*$/.test(rd)) warn('invalid_return_days', 'return_deadline_in_days', rd, 'return_deadline_in_days must be a positive integer.', 'Use e.g. 30.');
        if (boolState(r.accepts_returns) !== true) warn('return_days_without_returns', 'return_deadline_in_days', rd, 'return_deadline_in_days is set but accepts_returns is not true.', 'Set accepts_returns to true or remove the days.');
      }
      // reviews
      var rc = null;
      if (!isEmpty(r.review_count)) {
        if (!/^\d+$/.test(sv(r.review_count))) warn('invalid_review_count', 'review_count', sv(r.review_count), 'review_count must be a nonnegative integer.', 'Use a whole number.');
        else rc = parseInt(sv(r.review_count), 10);
      }
      if (!isEmpty(r.star_rating)) {
        var sr = sv(r.star_rating);
        if (!/^\d+(\.\d+)?$/.test(sr) || parseFloat(sr) > 5 || (sr.split('.')[1] || '').length > 2) warn('invalid_star_rating', 'star_rating', sr, 'star_rating must be 0-5 with at most 2 decimals.', 'Use e.g. 4.6.');
        else if (!(rc > 0)) warn('rating_without_reviews', 'star_rating', sr, 'star_rating needs a matching positive review_count.', 'Add review_count or remove the rating.');
      }
      // weight / dimensions
      if (!isEmpty(r.weight)) {
        if (!posDecimal(r.weight)) warn('invalid_weight', 'weight', sv(r.weight), 'weight must be a positive decimal.', 'Use e.g. 0.35.');
        if (isEmpty(r.item_weight_unit)) warn('weight_without_unit', 'weight', sv(r.weight), 'weight is set without item_weight_unit.', 'Add item_weight_unit (g, kg, oz or lb).');
      }
      var dimVals = ['length', 'width', 'height'].filter(function (f) { return !isEmpty(r[f]); });
      dimVals.forEach(function (f) { if (!posDecimal(r[f])) warn('invalid_dimensions', f, sv(r[f]), '"' + f + '" must be a positive decimal.', 'Use e.g. 12.5.'); });
      if (dimVals.length && isEmpty(r.dimensions_unit)) warn('invalid_dimensions', dimVals[0], '', 'Dimensions are set without dimensions_unit.', 'Add dimensions_unit (in, cm, ft, m or mm).');
      if (dimVals.length === 1) warn('invalid_dimensions', dimVals[0], '', 'At least two of length, width and height are needed.', 'Add another dimension.');
      if (!isEmpty(r.dimensions)) {
        var dm = parseMap(r.dimensions), okd = !!dm;
        if (dm) {
          var ks = Object.keys(dm), nums = ks.filter(function (k) { return ['length', 'width', 'height'].indexOf(k) >= 0; });
          okd = ks.every(function (k) { return ['length', 'width', 'height', 'unit'].indexOf(k) >= 0; }) && nums.length >= 2 && E.dimension_unit.indexOf(dm.unit) >= 0 && nums.every(function (k) { return posDecimal(dm[k]); });
        }
        if (!okd) warn('invalid_dimensions', 'dimensions', sv(r.dimensions), 'dimensions must have positive values for at least two of length/width/height plus a valid unit, and no other keys.', 'Example: {"length":"10","width":"5","unit":"cm"}.');
      }
      // urls (optional)
      ['seller_url', 'return_policy', 'seller_privacy_policy', 'seller_tos'].forEach(function (f) {
        if (!isEmpty(r[f]) && !isAbsUrl(sv(r[f]))) warn('invalid_optional_url', f, sv(r[f]), '"' + f + '" is not an absolute http(s) URL.', 'Use a full URL.');
      });
      var extras = isEmpty(r.additional_image_urls) ? [] : urlList(r.additional_image_urls);
      var badx = extras.filter(function (u) { return !isAbsUrl(u); });
      if (badx.length) warn('invalid_additional_image', 'additional_image_urls', badx.join(' '), badx.length + ' additional image URL(s) are invalid and will be omitted.', 'Use comma-separated absolute URLs (no spaces or semicolons).');

      // variants
      var gid = sv(r.group_id), lhv = boolState(r.listing_has_variations), vd = null;
      if (!isEmpty(r.variant_dict)) {
        vd = parseMap(r.variant_dict);
        if (!vd) warn('invalid_variant_dict', 'variant_dict', sv(r.variant_dict), 'variant_dict is not a valid JSON object.', 'Use e.g. {"color":"Black","size":"10"}.');
        else {
          var vks = Object.keys(vd);
          if (vks.some(function (k) { return k.trim() === '' || typeof vd[k] !== 'string' || vd[k].trim() === ''; })) warn('invalid_variant_dict', 'variant_dict', sv(r.variant_dict), 'variant_dict needs nonempty keys and string values.', 'Fix the empty or non-string entries.');
          if (!vks.length) vd = null;
        }
      }
      if (lhv === true && !gid) warn('variations_without_group_id', 'group_id', '', 'listing_has_variations is true but group_id is empty, so the variants cannot be grouped.', 'Set the same group_id on every variant of the product.', 'variants');
      var ignored = !gid || gid === itemId || lhv !== true;
      if (gid && gid === itemId && lhv === true) err('group_id_equals_item_id', 'group_id', gid, 'group_id equals item_id while listing_has_variations is true.', 'Use a parent group_id that differs from every item_id.', 'variants');
      if (vd && ignored) warn('variant_dict_ignored', 'variant_dict', '', 'variant_dict will be ignored: it needs listing_has_variations=true and a group_id different from item_id.', 'Set both, or remove variant_dict.', 'variants');
      if (gid && lhv !== true && groupInfo[gid] && (groupInfo[gid].size > 1)) warn('missing_listing_has_variations', 'listing_has_variations', sv(r.listing_has_variations), 'This row shares a group_id but listing_has_variations is not true.', 'Set listing_has_variations=true on every variant row.', 'variants');
      if (gid && vd && !ignored) {
        var info = groupInfo[gid], keyset = Object.keys(vd).sort().join('|');
        if (info.keys === null) info.keys = keyset;
        else if (info.keys !== keyset) warn('inconsistent_option_names', 'variant_dict', Object.keys(vd).join(','), 'Option names differ from other variants in group "' + gid + '".', 'Use the same option names for all variants of a group.', 'variants');
        var combo = Object.keys(vd).sort().map(function (k) { return k.toLowerCase() + '=' + String(vd[k]).trim().toLowerCase(); }).join('|');
        if (has(info.combos, combo)) err('duplicate_variant_options', 'variant_dict', sv(r.variant_dict), 'Same option combination as row ' + info.combos[combo] + ' in group "' + gid + '".', 'Each variant needs a unique combination of options.', 'variants');
        else info.combos[combo] = cur.row;
      }
      if (vd) {
        Object.keys(vd).forEach(function (k) {
          var lk = k.toLowerCase(), top = lk === 'color' || lk === 'colour' ? 'color' : lk === 'size' ? 'size' : null;
          if (top && !isEmpty(r[top]) && sv(r[top]).toLowerCase() !== String(vd[k]).trim().toLowerCase()) warn('variant_attribute_contradiction', top, sv(r[top]), 'Top-level ' + top + ' "' + sv(r[top]) + '" differs from variant_dict "' + vd[k] + '".', 'Keep them consistent.', 'variants');
        });
        var tl = title.toLowerCase(), vals = Object.keys(vd).map(function (k) { return String(vd[k]).trim().toLowerCase(); });
        if (title && !vals.some(function (x) { return x && tl.indexOf(x) >= 0; })) sug('title_no_variant_detail', 'title', title, 'Title has no variant detail although variant_dict is set.', 'Include the selected option(s) in the title.');
      }

      // ---- quality heuristics (not spec rules)
      var words = desc === '' ? 0 : desc.split(/\s+/).length;
      var wordsLabel = words + (words === 1 ? ' word' : ' words');
      if (desc && words < 20) sug('thin_description', 'description', wordsLabel, 'Description is short (' + wordsLabel + '). Heuristic: richer factual text helps agents.', 'Describe materials, use, size and what is included.');
      if (desc && title && desc.toLowerCase().replace(/[^a-z0-9]/g, '') === title.toLowerCase().replace(/[^a-z0-9]/g, '')) sug('description_same_as_title', 'description', '', 'Description repeats the title.', 'Write a real description.');
      if (title.length > 3 && /[A-Z]/.test(title) && title === title.toUpperCase()) sug('title_all_caps', 'title', title, 'Title is all capitals.', 'Use normal capitalisation.');
      if (isEmpty(r.gtin) && isEmpty(r.mpn)) sug('missing_gtin_mpn', 'gtin', '', 'Neither gtin nor mpn is set.', 'Add a GTIN or MPN if the product has one; do not invent one.');
      if (isEmpty(r.product_category)) sug('missing_product_category', 'product_category', '', 'product_category is not set.', 'Add a category path such as Home > Kitchen > Mugs.');
      if (isEmpty(r.condition)) sug('missing_condition', 'condition', '', 'condition is not set (may be treated as new).', 'Set condition explicitly.');
      var ctext = sv(r.product_category) + ' ' + title;
      var vdKeys = vd ? Object.keys(vd).map(function (k) { return k.trim().toLowerCase(); }) : [];
      function inVd(f) { return f === 'color' ? (vdKeys.indexOf('color') >= 0 || vdKeys.indexOf('colour') >= 0) : f === 'size' ? vdKeys.indexOf('size') >= 0 : false; }
      if (APPAREL.test(ctext)) ['color', 'size', 'material', 'gender', 'age_group'].forEach(function (f) { if (isEmpty(r[f]) && !inVd(f)) sug('missing_apparel_attribute', f, '', 'Apparel-like product has no "' + f + '".', 'Add ' + f + '.'); });
      else if (HOME.test(ctext) && isEmpty(r.material)) sug('missing_material', 'material', '', 'Furniture/home-like product has no material.', 'Add material.');
      if (isEmpty(r.accepts_returns)) sug('missing_accepts_returns', 'accepts_returns', '', 'accepts_returns is not set.', 'Set true or false.');
      if (isEmpty(r.return_policy)) sug('missing_return_policy', 'return_policy', '', 'return_policy URL is not set.', 'Add the returns page URL.');
      if (isEmpty(r.shipping_price) && isEmpty(r.shipping)) sug('missing_shipping_price', 'shipping_price', '', 'shipping_price is not set (omitted means unknown, not free).', 'Add e.g. 5.00 USD.');
      if (!extras.length) sug('no_additional_images', 'additional_image_urls', '', 'No additional images.', 'Add more product images.');
      if (isEmpty(r.review_count) && isEmpty(r.star_rating)) sug('no_review_data', 'review_count', '', 'No review data.', 'Add review_count and star_rating if you have real reviews.');
      if (cur.tk && titleCount[cur.tk] > 1) sug('duplicate_title_ungrouped', 'title', title, 'Same brand and title used by ' + titleCount[cur.tk] + ' items with no group_id.', 'Group variants with group_id, or make titles distinct.');
      if (multiCur && priceM && priceM.currency !== topCur) sug('mixed_currencies', 'price', priceM.currency, 'Currency differs from the feed majority (' + topCur + ').', 'Use one currency per feed unless this is intended.');
    }

    // products + scoring
    var sumScore = 0, sumQual = 0, valid = 0, tot = { error: 0, warning: 0, suggestion: 0 };
    prepared.forEach(function (p) {
      var c = p.counts, score = Math.max(0, 100 - 25 * c.error - 5 * c.warning - 2 * c.suggestion);
      var specValid = c.error === 0;
      if (specValid) valid++;
      sumScore += score; sumQual += Math.max(0, 100 - 5 * c.suggestion);
      tot.error += c.error; tot.warning += c.warning; tot.suggestion += c.suggestion;
      products.push({ row: p.row, item_id: p.item_id, title: sv(p.r.title), score: score, specValid: specValid, errors: c.error, warnings: c.warning, suggestions: c.suggestion });
    });
    var fixMap = nul(), fixList = [];
    issues.forEach(function (is) {
      var key = is.code + '|' + is.field;
      var f = fixMap[key];
      if (!f) { f = fixMap[key] = { code: is.code, severity: is.severity, category: is.category, field: is.field, message: is.message, fix: is.fix, specRef: is.specRef, count: 0, items: [] }; fixList.push(f); }
      f.count++;
      if (is.item_id && f.items.indexOf(is.item_id) < 0 && f.items.length < 1000) f.items.push(is.item_id);
    });
    var rank = { error: 0, warning: 1, suggestion: 2 };
    fixList.sort(function (a, b) { return rank[a.severity] - rank[b.severity] || b.count - a.count; });
    return {
      meta: { rulesSource: RULES.meta.source_url, rulesAccessed: RULES.meta.accessed, toolVersion: VERSION },
      summary: {
        products: n, specValidProducts: valid, errors: tot.error, warnings: tot.warning, suggestions: tot.suggestion,
        overallScore: n ? Math.round(sumScore / n) : 0, specScore: n ? Math.round(valid / n * 100) : 0, qualityScore: n ? Math.round(sumQual / n) : 0
      },
      products: products, issues: issues, fixList: fixList
    };
  }

  /* ------------------------------------------------------------------ analyze */
  function analyze(text, opts) {
    opts = opts || {};
    var parsed = parseFeed(text, opts);
    var source = opts.source && opts.source !== 'auto' ? opts.source : detectSource(parsed.headers);
    var mapped = mapToSpec(parsed.rows, source, opts);
    (parsed.hints || []).forEach(function (h) { mapped.notes.unshift(h); });
    var rep = checkFeed(mapped.rows, opts);
    rep.source = source;
    rep.format = parsed.format;
    rep.mapping = { notes: mapped.notes, unmappedColumns: mapped.unmappedColumns, format: parsed.format };
    rep.parseErrors = parsed.parseErrors;
    return rep;
  }

  /* ---------------------------------------------------------------------- csv */
  function csvCell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function issuesToCsv(report) {
    var cols = ['severity', 'category', 'code', 'item_id', 'row', 'field', 'value', 'message', 'fix'];
    var lines = [cols.join(',')];
    report.issues.forEach(function (is) { lines.push(cols.map(function (c) { return csvCell(is[c]); }).join(',')); });
    return lines.join('\n') + '\n';
  }

  return {
    VERSION: VERSION, RULES: RULES, parseFeed: parseFeed, detectSource: detectSource, mapToSpec: mapToSpec,
    checkFeed: checkFeed, analyze: analyze, issuesToCsv: issuesToCsv, validateGtin: validateGtin, parseMoney: parseMoney
  };
});
