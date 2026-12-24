'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { FC, good, check, codes, find } = require('./helpers');
const OPTS = { storeUrl: 'https://www.example.com', currency: 'USD', sellerName: 'Example Store' };

function shop(rows, extraHeaders) {
  const H = ['Handle', 'Title', 'Body (HTML)', 'Vendor', 'Product Category', 'Variant SKU', 'Variant Price', 'Variant Grams', 'Variant Inventory Tracker', 'Variant Inventory Qty', 'Variant Inventory Policy', 'Image Src', 'Status'].concat(extraHeaders || []);
  const csv = [H.join(',')].concat(rows.map(r => H.map(h => r[h] || '').join(','))).join('\n');
  return FC.mapToSpec(FC.parseFeed(csv, { format: 'csv' }).rows, 'shopify', OPTS);
}
const sbase = { Handle: 'mug', Title: 'Mug', Vendor: 'N', 'Variant SKU': 'M1', 'Variant Price': '5.00', 'Variant Inventory Qty': '0', 'Variant Inventory Policy': 'deny', 'Image Src': 'https://e.com/a.jpg' };
function woo(rows, headers) {
  const H = headers || ['ID', 'Type', 'SKU', 'Name', 'Published', 'Regular price', 'In stock?', 'Images', 'Brands', 'Weight (kg)', 'Length (cm)', 'Width (cm)', 'Height (cm)'];
  const csv = [H.join(',')].concat(rows.map(r => H.map(h => r[h] || '').join(','))).join('\n');
  return FC.mapToSpec(FC.parseFeed(csv, { format: 'csv' }).rows, 'woocommerce', OPTS);
}
const wbase = { ID: '1', Type: 'simple', SKU: 'W1', Name: 'Board', Published: '1', 'Regular price': '9.00', 'In stock?': '1', Images: 'https://e.com/b.jpg', Brands: 'N' };

/* 1 */
test('shopify: blank tracker means in_stock, with a note', () => {
  const m = shop([sbase]);
  assert.equal(m.rows[0].availability, 'in_stock');
  assert.ok(m.notes.some(n => /not tracked/.test(n)));
  assert.equal(shop([Object.assign({}, sbase, { 'Variant Inventory Tracker': 'shopify' })]).rows[0].availability, 'out_of_stock');
});
test('shopify: absent tracker column means in_stock', () => {
  const csv = 'Handle,Title,Variant SKU,Variant Price,Variant Inventory Qty,Variant Inventory Policy\nmug,Mug,M1,5.00,0,deny';
  const m = FC.mapToSpec(FC.parseFeed(csv, { format: 'csv' }).rows, 'shopify', OPTS);
  assert.equal(m.rows[0].availability, 'in_stock');
});

/* 2 */
for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
  test('hostile key ' + key + ': check, shopify, woo and openai paths do not crash', () => {
    const rows = [good({ item_id: key, group_id: key, offer_id: key, listing_has_variations: true, variant_dict: { color: 'Red' } }), good({ item_id: key + '2', group_id: key, listing_has_variations: true, variant_dict: { color: 'Blue' } })];
    const rep = check(rows);
    assert.equal(rep.summary.products, 2);
    assert.ok(codes(rep).includes('duplicate_item_id') === false);
    assert.doesNotThrow(() => FC.analyze(rows.map(r => JSON.stringify(r)).join('\n'), { format: 'jsonl' }));
    assert.equal(Object.prototype.polluted, undefined);
    const m = shop([Object.assign({}, sbase, { Handle: key, 'Variant SKU': key })]);
    assert.equal(m.rows.length, 1);
    const w = woo([Object.assign({}, wbase, { SKU: key })]);
    assert.equal(w.rows[0].item_id, key);
    const csv = key + ',title,price\nx,y,z\n';
    assert.doesNotThrow(() => FC.analyze(csv, { format: 'csv' }));
    const dup = check([good({ item_id: key }), good({ item_id: key })]);
    assert.ok(codes(dup).includes('duplicate_item_id'));
  });
}
test('hostile key: variant_dict with __proto__ option name does not pollute', () => {
  const m = shop([Object.assign({}, sbase, { 'Option1 Name': '__proto__', 'Option1 Value': 'x' }), Object.assign({}, sbase, { 'Variant SKU': 'M2', 'Option1 Value': 'y' })].map(r => r), ['Option1 Name', 'Option1 Value']);
  assert.equal(({}).x, undefined); assert.equal(m.rows.length, 2);
});

/* 3 */
test('woo: Published -1, 0, 2 give notes and rows are still emitted', () => {
  const m = woo([Object.assign({}, wbase, { Published: '-1' }), Object.assign({}, wbase, { ID: '2', SKU: 'W2', Published: '0' }), Object.assign({}, wbase, { ID: '3', SKU: 'W3', Published: '2' }), Object.assign({}, wbase, { ID: '4', SKU: 'W4' })]);
  assert.equal(m.rows.length, 4);
  assert.ok(m.notes.some(n => /Published = -1 \(draft\)/.test(n)));
  assert.ok(m.notes.some(n => /Published = 0 \(private\)/.test(n)));
  assert.ok(m.notes.some(n => /Published = 2 \(pending/.test(n)));
  assert.ok(!m.notes.some(n => /Columns not used.*Published/.test(n)));
});
test('shopify: old export Published FALSE without Status gets a note', () => {
  const csv = 'Handle,Title,Published,Variant SKU,Variant Price\nmug,Mug,FALSE,M1,5.00\nmug2,Mug2,TRUE,M2,5.00';
  const m = FC.mapToSpec(FC.parseFeed(csv, { format: 'csv' }).rows, 'shopify', OPTS);
  assert.equal(m.rows.length, 2);
  assert.ok(m.notes.some(n => /Published = FALSE/.test(n)));
});

/* 4 */
test('html detection and stripping are linear', () => {
  const evil = '<a'.repeat(200000);
  let t = Date.now();
  const rep = check(good({ description: evil }));
  assert.ok(Date.now() - t < 1000, 'check took ' + (Date.now() - t));
  assert.ok(!codes(rep).includes('html_in_description'));
  t = Date.now();
  const m = shop([Object.assign({}, sbase, { 'Body (HTML)': '"' + evil + '"' })]);
  assert.ok(Date.now() - t < 1000, 'map took ' + (Date.now() - t));
  assert.equal(m.rows.length, 1);
  t = Date.now();
  check(good({ description: '<'.repeat(200000) + ' x' }));
  assert.ok(Date.now() - t < 1000);
});
test('html detection and stripping still work', () => {
  assert.ok(codes(check(good({ description: 'Nice <b>mug</b> here' }))).includes('html_in_description'));
  assert.ok(!codes(check(good({ description: 'a < b and c > d' }))).includes('html_in_description'));
  const m = shop([Object.assign({}, sbase, { 'Body (HTML)': '"<p>One</p><p>Two<br/>Three</p>"' })]);
  assert.equal(m.rows[0].description, 'One Two Three');
});

/* 5 */
test('apparel/home heuristics use word boundaries', () => {
  for (const t of ['Phone Case', 'Pantry Jar', 'Address Book', 'Portable Charger', 'Vegetable Peeler']) {
    const c = codes(check(good({ title: t, product_category: '' })));
    assert.ok(!c.includes('missing_apparel_attribute'), t);
    assert.ok(!c.includes('missing_material'), t);
  }
  assert.ok(codes(check(good({ title: 'Cotton Shirts' }))).includes('missing_apparel_attribute'));
  assert.ok(codes(check(good({ title: 'Wool Socks' }))).includes('missing_apparel_attribute'));
  assert.ok(codes(check(good({ title: 'Oak Tables' }))).includes('missing_material'));
  assert.ok(codes(check(good({ title: 'Bookshelves' }))).includes('missing_material') === false);
  assert.ok(codes(check(good({ title: 'Wall shelves' }))).includes('missing_material'));
});

/* 6 */
test('apparel suggestions accept variant_dict color/size', () => {
  const r = good({ title: 'Wool Hat - Red / M', group_id: 'g', listing_has_variations: true, variant_dict: { Colour: 'Red', size: 'M' } });
  const rep = check(r);
  assert.equal(find(rep, 'missing_apparel_attribute', 'color').length, 0);
  assert.equal(find(rep, 'missing_apparel_attribute', 'size').length, 0);
  assert.equal(find(rep, 'missing_apparel_attribute', 'material').length, 1);
  assert.equal(find(check(good({ title: 'Wool Hat' })), 'missing_apparel_attribute', 'color').length, 1);
});

/* 7 */
test('woo: fewer than two dimensions are skipped with a note; weight note added', () => {
  const m = woo([Object.assign({}, wbase, { 'Weight (kg)': '1', 'Length (cm)': '10' }), Object.assign({}, wbase, { ID: '2', SKU: 'W2', 'Length (cm)': '10', 'Width (cm)': '5' })]);
  assert.equal(m.rows[0].length, undefined); assert.equal(m.rows[0].dimensions_unit, undefined);
  assert.equal(m.rows[1].length, '10'); assert.equal(m.rows[1].width, '5'); assert.equal(m.rows[1].dimensions_unit, 'cm');
  assert.ok(m.notes.some(n => /only one of Length\/Width\/Height/.test(n)));
  assert.ok(m.notes.some(n => /shipping weight/.test(n)));
});
test('shopify: grams note says shipping weight', () => {
  assert.ok(shop([Object.assign({}, sbase, { 'Variant Grams': '300' })]).notes.some(n => /shipping weight/.test(n)));
});

/* 8 */
test('shopify: taxonomy ID Product Category is not mapped', () => {
  const m = shop([Object.assign({}, sbase, { 'Product Category': 'aa-1-2' })]);
  assert.equal(m.rows[0].product_category, undefined);
  assert.ok(m.notes.some(n => /taxonomy ID/.test(n)));
  const t = shop([Object.assign({}, sbase, { 'Product Category': 'Home & Garden > Kitchen' })]);
  assert.equal(t.rows[0].product_category, 'Home & Garden > Kitchen');
});

/* 9 */
test('unknown currency code warns', () => {
  assert.ok(codes(check(good({ price: '5.00 ZZZ' }))).includes('unknown_currency'));
  assert.ok(!codes(check(good({ price: '5.00 EUR' }))).includes('unknown_currency'));
});
test('local and private URLs warn', () => {
  for (const u of ['http://localhost:3000/p', 'https://shop.local/p', 'https://192.168.1.5/p', 'https://10.0.0.1/p', 'https://172.20.1.1/p', 'https://127.0.0.1/p']) {
    assert.ok(codes(check(good({ url: u }))).includes('url_not_public'), u);
    assert.ok(codes(check(good({ image_url: u + '.jpg' }))).includes('url_not_public'), u);
  }
  for (const u of ['https://example.com/p', 'https://172.32.0.1/p', 'https://8.8.8.8/p']) assert.ok(!codes(check(good({ url: u }))).includes('url_not_public'), u);
});
test('listing_has_variations true without group_id warns', () => {
  assert.ok(codes(check(good({ listing_has_variations: true }))).includes('variations_without_group_id'));
  assert.ok(!codes(check(good({ listing_has_variations: true, group_id: 'g' }))).includes('variations_without_group_id'));
  assert.ok(!codes(check(good())).includes('variations_without_group_id'));
});
test('offer_id containing the price amount warns', () => {
  assert.ok(codes(check(good({ offer_id: 'SKU-18.00-A' }))).includes('offer_id_contains_price'));
  assert.ok(codes(check(good({ offer_id: 'O1800' }))).includes('offer_id_contains_price'));
  assert.ok(!codes(check(good({ offer_id: 'O-OFFER-77' }))).includes('offer_id_contains_price'));
  assert.ok(!codes(check(good({ offer_id: 'O-118005' }))).includes('offer_id_contains_price'));
});

/* 10 */
test('semicolon-separated header is parsed and noted', () => {
  const rep = FC.analyze('item_id;title;price\nA1;Mug;5.00 USD', { format: 'csv' });
  assert.ok(rep.mapping.notes.some(n => /semicolon-separated/.test(n)));
  assert.equal(FC.parseFeed('item_id;title\nA;B', { format: 'csv' }).rows[0].title, 'B');
  assert.ok(!FC.analyze('item_id,title\nA,B', { format: 'csv' }).mapping.notes.some(n => /semicolon/.test(n)));
});
test('no recognised columns gives a note', () => {
  const rep = FC.analyze('foo,bar\n1,2', { format: 'csv' });
  assert.ok(rep.mapping.notes.some(n => /No recognised spec columns/.test(n)));
  assert.ok(!FC.analyze('item_id,title\nA,B', { format: 'csv' }).mapping.notes.some(n => /No recognised/.test(n)));
});
test('google merchant columns: note and safe link mapping', () => {
  const m = FC.mapToSpec(FC.parseFeed('id,title,link,image_link,price\nA,T,https://e.com/p,https://e.com/i.jpg,5.00 USD', { format: 'csv' }).rows, 'openai', {});
  assert.equal(m.rows[0].url, 'https://e.com/p'); assert.equal(m.rows[0].image_url, 'https://e.com/i.jpg');
  assert.ok(m.notes.some(n => /Google Merchant/.test(n)));
  assert.ok(!m.unmappedColumns.includes('link'));
});
test('short rows give a parse warning', () => {
  const p = FC.parseFeed('a,b,c\n1,2\n1,2,3', { format: 'csv' });
  assert.equal(p.parseErrors.length, 1); assert.equal(p.parseErrors[0].line, 2);
  assert.match(p.parseErrors[0].message, /missing cells/);
  assert.equal(p.rows[0].c, '');
});

/* 11 */
test('thin description pluralises', () => {
  const one = find(check(good({ description: 'Mug' })), 'thin_description')[0];
  assert.equal(one.value, '1 word'); assert.match(one.message, /\(1 word\)/);
  assert.equal(find(check(good({ description: 'Nice mug' })), 'thin_description')[0].value, '2 words');
});

/* 12 */
test('fixList entries carry specRef', () => {
  const rep = check([good({ price: 'x' }), good({ item_id: 'B', description: 'Short' })]);
  assert.ok(rep.fixList.length > 0);
  const spec = rep.fixList.find(f => f.category === 'spec'), q = rep.fixList.find(f => f.category === 'quality');
  assert.match(spec.specRef, /^https:\/\/.+#/); assert.equal(q.specRef, null);
  rep.fixList.forEach(f => assert.ok('specRef' in f));
});
