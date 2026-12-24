'use strict';
const FC = require('../docs/lib/feedcheck.js');
function good(over) {
  return Object.assign({
    item_id: 'SKU-1', title: 'Ceramic mug', description: 'A dishwasher-safe ceramic mug with a comfortable handle, glazed inside and out, holding 350 mL of any hot drink.',
    url: 'https://example.com/p/mug', brand: 'Northline', seller_name: 'Northline Home', image_url: 'https://example.com/i/mug.jpg',
    availability: 'in_stock', price: '18.00 USD', target_countries: ['US']
  }, over || {});
}
function check(rows, opts) { return FC.checkFeed(Array.isArray(rows) ? rows : [rows], opts); }
function codes(rep) { return rep.issues.map(i => i.code); }
function find(rep, code, field) { return rep.issues.filter(i => i.code === code && (!field || i.field === field)); }
module.exports = { FC, good, check, codes, find };
