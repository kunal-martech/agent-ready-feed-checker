'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { FC } = require('./helpers');
const OPTS = { storeUrl: 'https://www.example.com/', currency: 'USD', sellerName: 'Example Store' };
function shop(rows, opts) {
  const H = ['Handle', 'Title', 'Body (HTML)', 'Vendor', 'Option1 Name', 'Option1 Value', 'Variant SKU', 'Variant Price', 'Variant Compare At Price', 'Variant Barcode', 'Variant Grams', 'Variant Inventory Tracker', 'Variant Inventory Qty', 'Variant Inventory Policy', 'Image Src', 'Variant Image', 'Status', 'Type'];
  const csv = [H.join(',')].concat(rows.map(r => H.map(h => r[h] || '').join(','))).join('\n');
  const p = FC.parseFeed(csv, { format: 'csv' });
  return FC.mapToSpec(p.rows, 'shopify', opts || OPTS);
}
const base = { Handle: 'tote', Title: 'Tote', 'Body (HTML)': '<p>Big &amp; strong</p>', Vendor: 'Northline', 'Option1 Name': 'Color', 'Option1 Value': 'Red', 'Variant SKU': 'T-R', 'Variant Price': '10.00', 'Variant Inventory Tracker': 'shopify', 'Variant Inventory Qty': '3', 'Variant Inventory Policy': 'deny', 'Image Src': 'https://example.com/a.jpg' };

test('shopify: single variant maps basic fields', () => {
  const m = shop([Object.assign({}, base, { 'Option1 Name': 'Title', 'Option1 Value': 'Default Title' })]);
  const r = m.rows[0];
  assert.equal(r.item_id, 'T-R'); assert.equal(r.title, 'Tote'); assert.equal(r.brand, 'Northline');
  assert.equal(r.price, '10.00 USD'); assert.equal(r.url, 'https://www.example.com/products/tote');
  assert.equal(r.group_id, undefined); assert.equal(r.seller_name, 'Example Store');
  assert.deepEqual(r.target_countries, ['US']);
});
test('shopify: HTML stripped and noted', () => {
  const m = shop([base]);
  assert.equal(m.rows[0].description, 'Big & strong');
  assert.ok(m.notes.some(n => /HTML was stripped/.test(n)));
});
test('shopify: rows with the same handle merge; images go to additional_image_urls', () => {
  const m = shop([base,
    { Handle: 'tote', 'Option1 Value': 'Blue', 'Variant SKU': 'T-B', 'Variant Price': '10.00', 'Image Src': 'https://example.com/b.jpg' },
    { Handle: 'tote', 'Image Src': 'https://example.com/c.jpg' }]);
  assert.equal(m.rows.length, 2);
  assert.equal(m.rows[0].image_url, 'https://example.com/a.jpg');
  assert.deepEqual(m.rows[0].additional_image_urls, ['https://example.com/b.jpg', 'https://example.com/c.jpg']);
});
test('shopify: variants get group_id, listing_has_variations and variant_dict', () => {
  const m = shop([base, { Handle: 'tote', 'Option1 Value': 'Blue', 'Variant SKU': 'T-B', 'Variant Price': '10.00' }]);
  assert.equal(m.rows[1].group_id, 'tote'); assert.equal(m.rows[1].listing_has_variations, true);
  assert.deepEqual(m.rows[1].variant_dict, { Color: 'Blue' });
  assert.equal(m.rows[1].title, 'Tote - Blue');
});
test('shopify: Default Title option is skipped', () => {
  const m = shop([Object.assign({}, base, { 'Option1 Name': 'Title', 'Option1 Value': 'Default Title' })]);
  assert.equal(m.rows[0].variant_dict, undefined);
});
test('shopify: missing SKU generates handle-number and notes it', () => {
  const m = shop([Object.assign({}, base, { 'Variant SKU': '' })]);
  assert.equal(m.rows[0].item_id, 'tote-1'); assert.ok(m.notes.some(n => /no Variant SKU/.test(n)));
});
test('shopify: compare-at price swap', () => {
  const m = shop([Object.assign({}, base, { 'Variant Compare At Price': '15.00' })]);
  assert.equal(m.rows[0].price, '15.00 USD'); assert.equal(m.rows[0].sale_price, '10.00 USD');
  const n = shop([Object.assign({}, base, { 'Variant Compare At Price': '8.00' })]);
  assert.equal(n.rows[0].price, '10.00 USD'); assert.equal(n.rows[0].sale_price, undefined);
});
test('shopify: availability rules', () => {
  const av = (q, p) => shop([Object.assign({}, base, { 'Variant Inventory Qty': q, 'Variant Inventory Policy': p })]).rows[0].availability;
  assert.equal(av('5', 'deny'), 'in_stock'); assert.equal(av('0', 'continue'), 'backorder');
  assert.equal(av('0', 'deny'), 'out_of_stock'); assert.equal(av('-2', 'deny'), 'out_of_stock'); assert.equal(av('', 'deny'), 'unknown');
});
test('shopify: barcode mapped only when valid length and digits; apostrophe stripped', () => {
  assert.equal(shop([Object.assign({}, base, { 'Variant Barcode': "'4006381333931" })]).rows[0].gtin, '4006381333931');
  const bad = shop([Object.assign({}, base, { 'Variant Barcode': 'abc123' })]);
  assert.equal(bad.rows[0].gtin, undefined); assert.ok(bad.notes.some(n => /Barcode/.test(n)));
});
test('shopify: grams, variant image, draft note', () => {
  const m = shop([Object.assign({}, base, { 'Variant Grams': '250', 'Variant Image': 'https://example.com/v.jpg', Status: 'draft' })]);
  assert.equal(m.rows[0].weight, '250'); assert.equal(m.rows[0].item_weight_unit, 'g');
  assert.equal(m.rows[0].image_url, 'https://example.com/v.jpg');
  assert.ok(m.notes.some(n => /draft or archived/.test(n)));
});
test('shopify: missing options produce notes and required-field errors downstream', () => {
  const m = shop([base], {});
  assert.equal(m.rows[0].url, ''); assert.equal(m.rows[0].price, '10.00');
  assert.ok(m.notes.some(n => /store URL/.test(n)) && m.notes.some(n => /currency/.test(n)) && m.notes.some(n => /seller/.test(n)));
  const rep = FC.checkFeed(m.rows);
  assert.ok(rep.issues.some(i => i.code === 'missing_required_field' && i.field === 'url'));
  assert.ok(rep.issues.some(i => i.code === 'invalid_price'));
});
function woo(rows, opts) {
  const H = ['ID', 'Type', 'SKU', 'Name', 'Description', 'Short description', 'In stock?', 'Backorders allowed?', 'Sale price', 'Regular price', 'Categories', 'Images', 'Parent', 'Weight (lbs)', 'Length (cm)', 'Width (cm)', 'Height (cm)', 'Attribute 1 name', 'Attribute 1 value(s)', 'Brands'];
  const q = v => /[",]/.test(v || '') ? '"' + v.replace(/"/g, '""') + '"' : (v || '');
  const csv = [H.join(',')].concat(rows.map(r => H.map(h => q(r[h])).join(','))).join('\n');
  return FC.mapToSpec(FC.parseFeed(csv, { format: 'csv' }).rows, 'woocommerce', opts || OPTS);
}
const wp = { ID: '10', Type: 'simple', SKU: 'W1', Name: 'Board', Description: '<p>Solid board</p>', 'In stock?': '1', 'Regular price': '25.00', Categories: 'Kitchen > Boards, Gifts', Images: 'https://example.com/a.jpg, https://example.com/b.jpg', Brands: 'Northline' };
test('woo: simple product maps', () => {
  const r = woo([wp]).rows[0];
  assert.equal(r.item_id, 'W1'); assert.equal(r.description, 'Solid board'); assert.equal(r.price, '25.00 USD');
  assert.equal(r.url, 'https://www.example.com/?p=10'); assert.equal(r.product_category, 'Kitchen > Boards');
  assert.equal(r.image_url, 'https://example.com/a.jpg'); assert.deepEqual(r.additional_image_urls, ['https://example.com/b.jpg']);
  assert.equal(r.brand, 'Northline');
});
test('woo: missing SKU becomes woo-ID; missing brand empty', () => {
  const r = woo([Object.assign({}, wp, { SKU: '', Brands: '' })]).rows[0];
  assert.equal(r.item_id, 'woo-10'); assert.equal(r.brand, '');
});
test('woo: variable parent is not emitted but feeds its variations', () => {
  const m = woo([
    { ID: '20', Type: 'variable', SKU: 'HOOD', Name: 'Hoodie', Description: 'Warm hoodie', Categories: 'Clothing', Images: 'https://example.com/h.jpg', Brands: 'Northline', 'Attribute 1 name': 'Size' },
    { ID: '21', Type: 'variation', SKU: 'HOOD-S', Name: 'Hoodie - S', 'In stock?': '1', 'Regular price': '45.00', Parent: 'id:20', 'Attribute 1 name': 'Size', 'Attribute 1 value(s)': 'S' },
    { ID: '22', Type: 'variation', SKU: 'HOOD-M', Name: 'Hoodie - M', 'In stock?': '1', 'Regular price': '45.00', Parent: 'HOOD', 'Attribute 1 name': 'Size', 'Attribute 1 value(s)': 'M' }]);
  assert.equal(m.rows.length, 2);
  const r = m.rows[0];
  assert.equal(r.group_id, 'HOOD'); assert.equal(r.listing_has_variations, true); assert.deepEqual(r.variant_dict, { Size: 'S' });
  assert.equal(r.description, 'Warm hoodie'); assert.equal(r.brand, 'Northline'); assert.equal(r.image_url, 'https://example.com/h.jpg');
  assert.equal(m.rows[1].group_id, 'HOOD');
});
test('woo: availability rules', () => {
  const av = (s, b) => woo([Object.assign({}, wp, { 'In stock?': s, 'Backorders allowed?': b })]).rows[0].availability;
  assert.equal(av('1', ''), 'in_stock'); assert.equal(av('0', ''), 'out_of_stock'); assert.equal(av('0', '1'), 'backorder');
  assert.equal(av('0', 'notify'), 'backorder'); assert.equal(av('backorder', ''), 'backorder'); assert.equal(av('', ''), 'unknown');
});
test('woo: sale price, external and grouped skipped, units from headers', () => {
  const m = woo([Object.assign({}, wp, { 'Sale price': '20.00', 'Weight (lbs)': '2', 'Length (cm)': '40', 'Width (cm)': '28' }), { ID: '30', Type: 'external', SKU: 'X', Name: 'Ext' }, { ID: '31', Type: 'grouped', SKU: 'Y', Name: 'Grp' }]);
  assert.equal(m.rows.length, 1);
  assert.equal(m.rows[0].sale_price, '20.00 USD'); assert.equal(m.rows[0].item_weight_unit, 'lb'); assert.equal(m.rows[0].dimensions_unit, 'cm');
  assert.ok(m.notes.some(n => /2 external\/grouped/.test(n)));
});
test('openai: aliases resolved and noted; unknown columns noted', () => {
  const m = FC.mapToSpec([{ id: 'A', item_group_id: 'G', Title: 'x', weird_col: '1' }], 'openai');
  assert.equal(m.rows[0].item_id, 'A'); assert.equal(m.rows[0].group_id, 'G');
  assert.ok(m.notes.some(n => /"id" was read as "item_id"/.test(n)));
  assert.deepEqual(m.unmappedColumns, ['weird_col']);
});
test('openai: alias winners follow the spec text', () => {
  const m = FC.mapToSpec([{ item_id: 'A', id: 'B', enable_search: 'false', is_eligible_search: 'true' }], 'openai');
  assert.equal(m.rows[0].item_id, 'A'); assert.equal(m.rows[0].is_eligible_search, 'false');
  assert.equal(m.rows[0].__aliasBoth.length, 2);
});
test('openai: legacy Custom_variant pairs become variant_dict; explicit dict wins', () => {
  const m = FC.mapToSpec([{ item_id: 'A', Custom_variant1_category: 'Color', Custom_variant1_option: 'Red', custom_variant2_category: 'Size', custom_variant2_option: 'M' }, { item_id: 'B', variant_dict: '{"a":"b"}', Custom_variant1_category: 'Color', Custom_variant1_option: 'Red' }], 'openai');
  assert.deepEqual(m.rows[0].variant_dict, { Color: 'Red', Size: 'M' });
  assert.equal(m.rows[1].variant_dict, '{"a":"b"}');
});
