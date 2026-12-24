'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { FC } = require('./helpers');

test('gtin: valid 8, 12, 13, 14 digit codes', () => {
  for (const g of ['96385074', '036000291452', '4006381333931', '10012345678902']) assert.equal(FC.validateGtin(g), true, g);
});
test('gtin: bad check digit rejected', () => {
  for (const g of ['96385075', '036000291453', '4006381333932']) assert.equal(FC.validateGtin(g), false, g);
});
test('gtin: wrong length, spaces, dashes, letters, ISBN-10 rejected', () => {
  for (const g of ['1234567', '123456789', '4006 381333931', '4006-381333931', '40063813339A1', '0306406152', '', null, undefined]) assert.equal(FC.validateGtin(g), false, String(g));
});
test('gtin: leading zeros keep their meaning', () => {
  assert.equal(FC.validateGtin('0036000291452'), true);
});
test('money: valid values', () => {
  assert.deepEqual(FC.parseMoney('79.99 USD'), { amount: 79.99, currency: 'USD', decimals: 2 });
  assert.deepEqual(FC.parseMoney('5 JPY'), { amount: 5, currency: 'JPY', decimals: 0 });
  assert.equal(FC.parseMoney(' 0.50 EUR ').amount, 0.5);
});
test('money: invalid forms return null', () => {
  for (const m of ['79.99', 'USD 79.99', '79.99USD', '79.99 usd', '1,299.00 USD', '1e3 USD', '$5.00', '', '5.00  USD', '.5 USD', '5. USD']) assert.equal(FC.parseMoney(m), null, m);
  assert.equal(FC.parseMoney(5), null);
});
test('money: negative amount parses (callers reject)', () => {
  assert.equal(FC.parseMoney('-1.00 USD').amount, -1);
});
