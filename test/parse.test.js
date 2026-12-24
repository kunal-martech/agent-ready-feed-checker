'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { FC } = require('./helpers');

test('csv: quoted commas, newlines and doubled quotes', () => {
  const r = FC.parseFeed('a,b\n"x, y","line1\nline2 ""q"""\n', { format: 'csv' });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].a, 'x, y');
  assert.equal(r.rows[0].b, 'line1\nline2 "q"');
});
test('csv: strips UTF-8 BOM and handles CRLF', () => {
  const r = FC.parseFeed('﻿item_id,title\r\n1,A\r\n2,B\r\n', { format: 'csv' });
  assert.deepEqual(r.headers, ['item_id', 'title']);
  assert.equal(r.rows.length, 2);
});
test('csv: blank lines skipped, short rows padded, values stay strings', () => {
  const r = FC.parseFeed('a,b,c\n1,2\n\n3,4,5\n', { format: 'csv' });
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].c, '');
  assert.equal(r.rows[1].a, '3');
});
test('csv: extra cells and duplicate headers reported', () => {
  const r = FC.parseFeed('a,a\n1,2,3\n', { format: 'csv' });
  assert.equal(r.parseErrors.length, 2);
  assert.equal(r.rows[0].a, '1');
});
test('csv: unterminated quote reported', () => {
  const r = FC.parseFeed('a,b\n1,"oops\n', { format: 'csv' });
  assert.ok(r.parseErrors.some(e => /Unterminated/.test(e.message)));
});
test('csv: leading zeros preserved', () => {
  assert.equal(FC.parseFeed('gtin\n00012345678905\n', { format: 'csv' }).rows[0].gtin, '00012345678905');
});
test('tsv parses and is auto-detected from the header', () => {
  const r = FC.parseFeed('item_id\ttitle\n1\tA, B\n');
  assert.equal(r.format, 'tsv'); assert.equal(r.rows[0].title, 'A, B');
});
test('json: array and wrapper objects', () => {
  assert.equal(FC.parseFeed('[{"item_id":"1"},{"item_id":"2"}]').rows.length, 2);
  assert.equal(FC.parseFeed('{"products":[{"item_id":"1"}]}').rows.length, 1);
  assert.equal(FC.parseFeed('{"items":[{"item_id":"1"}]}', { format: 'json' }).rows.length, 1);
});
test('json: keeps JSON types and skips non-objects', () => {
  const r = FC.parseFeed('[{"price":5,"target_countries":["US"]},3]');
  assert.equal(r.rows.length, 1); assert.equal(r.rows[0].price, 5); assert.equal(r.parseErrors.length, 1);
});
test('json: invalid json gives parse error and no rows', () => {
  const r = FC.parseFeed('[{"a":', { format: 'json' });
  assert.equal(r.rows.length, 0); assert.equal(r.parseErrors.length, 1);
});
test('jsonl: blank lines skipped, bad line reported', () => {
  const r = FC.parseFeed('{"item_id":"1"}\n\n{bad}\n{"item_id":"2"}\n');
  assert.equal(r.format, 'jsonl'); assert.equal(r.rows.length, 2);
  assert.deepEqual(r.parseErrors.map(e => e.line), [3]);
});
test('format detection by filename beats sniffing', () => {
  assert.equal(FC.parseFeed('a,b\n1,2\n', { filename: 'feed.tsv' }).format, 'tsv');
  assert.equal(FC.parseFeed('{"a":1}', { filename: 'feed.jsonl' }).format, 'jsonl');
});
test('empty input gives no rows', () => {
  const r = FC.parseFeed('', { format: 'csv' });
  assert.equal(r.rows.length, 0);
});
test('detectSource: openai, shopify, woocommerce', () => {
  assert.equal(FC.detectSource(['item_id', 'title']), 'openai');
  assert.equal(FC.detectSource(['Handle', 'Title', 'Variant Price']), 'shopify');
  assert.equal(FC.detectSource(['ID', 'Type', 'SKU', 'Name', 'Regular price']), 'woocommerce');
});
