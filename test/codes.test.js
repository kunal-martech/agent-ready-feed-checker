'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { FC, good, check, codes, find } = require('./helpers');

function has(rows, code, field) { const rep = check(rows); assert.ok(find(rep, code, field).length, code + ' not raised; got ' + codes(rep).join(',')); return rep; }

test('a good row has no spec errors or warnings', () => {
  const rep = check(good());
  assert.equal(rep.summary.errors, 0); assert.equal(rep.summary.warnings, 0);
});
test('error: missing_required_field for each required field', () => {
  for (const f of ['item_id', 'title', 'description', 'url', 'brand', 'seller_name', 'image_url', 'availability', 'price', 'target_countries']) {
    const row = good(); delete row[f]; has(row, 'missing_required_field', f);
  }
});
test('error: empty and whitespace-only values count as missing', () => {
  has(good({ title: '   ' }), 'missing_required_field', 'title');
  has(good({ target_countries: [] }), 'missing_required_field', 'target_countries');
});
test('error: invalid_availability (including wrong case)', () => {
  has(good({ availability: 'instock' }), 'invalid_availability');
  has(good({ availability: 'In_Stock' }), 'invalid_availability');
});
test('availability: all five enum values accepted', () => {
  for (const a of ['in_stock', 'out_of_stock', 'pre_order', 'backorder', 'unknown']) assert.equal(check(good({ availability: a })).summary.errors, 0, a);
});
test('error: invalid_price variants', () => {
  for (const p of ['18', '$18.00', '18.00 usd', '0.00 USD', '-5.00 USD', '1,000.00 USD', '18.005 USD', '5.5 JPY']) has(good({ price: p }), 'invalid_price', 'price');
  assert.equal(check(good({ price: '1000 JPY' })).summary.errors, 0);
});
test('error: invalid_url for relative and non-http urls', () => {
  has(good({ url: '/p/mug' }), 'invalid_url', 'url');
  has(good({ image_url: 'ftp://example.com/a.jpg' }), 'invalid_url', 'image_url');
  has(good({ url: 'https://example.com/a b' }), 'invalid_url', 'url');
});
test('error: invalid_target_countries and unsupported_country warning', () => {
  has(good({ target_countries: ['us'] }), 'invalid_target_countries');
  has(good({ target_countries: 'USA' }), 'invalid_target_countries');
  has(good({ target_countries: ['US', 'GB'] }), 'unsupported_country');
  assert.equal(check(good({ target_countries: '["US","CA"]' })).summary.errors, 0);
  assert.equal(check(good({ target_countries: 'US, MX' })).summary.warnings, 0);
});
test('error: duplicate_item_id and duplicate_offer_id', () => {
  const rep = check([good(), good({ offer_id: 'o1' }), good({ item_id: 'B', offer_id: 'o1' })]);
  assert.equal(find(rep, 'duplicate_item_id').length, 1);
  assert.equal(find(rep, 'duplicate_offer_id').length, 1);
});
test('error: group_id equal to item_id with listing_has_variations=true', () => {
  has(good({ group_id: 'SKU-1', listing_has_variations: true }), 'group_id_equals_item_id');
});
test('error: duplicate_variant_options within a group', () => {
  const v = (id) => good({ item_id: id, group_id: 'G', listing_has_variations: true, variant_dict: { color: 'Red' } });
  assert.equal(find(check([v('a'), v('b')]), 'duplicate_variant_options').length, 1);
  assert.equal(find(check([v('a'), good({ item_id: 'b', group_id: 'G', listing_has_variations: true, variant_dict: { color: 'Blue' } })]), 'duplicate_variant_options').length, 0);
});
test('error: placeholder in required field; warning in optional field', () => {
  has(good({ brand: 'N/A' }), 'placeholder_required', 'brand');
  has(good({ seller_name: 'unknown' }), 'placeholder_required', 'seller_name');
  has(good({ material: 'none' }), 'placeholder_optional', 'material');
});
test('warning: invalid_gtin', () => { has(good({ gtin: '1234567890123' }), 'invalid_gtin'); assert.equal(find(check(good({ gtin: '4006381333931' })), 'invalid_gtin').length, 0); });
test('warning: invalid_enum_value for condition, gender, age_group, units', () => {
  for (const [f, v] of [['condition', 'refurb'], ['gender', 'men'], ['age_group', 'adult '.toUpperCase()], ['item_weight_unit', 'lbs'], ['dimensions_unit', 'inch']]) has(good({ [f]: v }), 'invalid_enum_value', f);
});
test('warning: sale price rules', () => {
  has(good({ sale_price: '18.00 USD' }), 'sale_price_not_lower');
  has(good({ sale_price: '10.00 EUR' }), 'sale_price_currency_mismatch');
  has(good({ sale_price: 'cheap' }), 'invalid_sale_price');
  assert.equal(check(good({ sale_price: '15.00 USD' })).summary.warnings, 0);
});
test('warning: shipping_price rules and shipping tuple', () => {
  has(good({ shipping_price: '-1.00 USD' }), 'invalid_shipping_price');
  has(good({ shipping_price: '5.00 EUR' }), 'shipping_currency_mismatch');
  has(good({ shipping: 'US:Standard:5.00 USD' }), 'invalid_shipping');
  has(good({ shipping: 'US::Standard:5.00 USD', shipping_price: '5.00 USD' }), 'shipping_both');
  assert.equal(find(check(good({ shipping: 'US::Standard:5.00 USD' })), 'invalid_shipping').length, 0);
  assert.equal(find(check(good({ shipping_price: '0.00 USD' })), 'invalid_shipping_price').length, 0);
});
test('warning: star_rating and review_count', () => {
  has(good({ star_rating: 5.5, review_count: 3 }), 'invalid_star_rating');
  has(good({ star_rating: '4.123', review_count: 3 }), 'invalid_star_rating');
  has(good({ star_rating: 4.5 }), 'rating_without_reviews');
  has(good({ star_rating: 4.5, review_count: 0 }), 'rating_without_reviews');
  has(good({ review_count: '-1' }), 'invalid_review_count');
  assert.equal(check(good({ star_rating: 4.5, review_count: 10 })).summary.warnings, 0);
});
test('warning: returns', () => {
  has(good({ return_deadline_in_days: 30 }), 'return_days_without_returns');
  has(good({ return_deadline_in_days: 'x', accepts_returns: true }), 'invalid_return_days');
  assert.equal(check(good({ return_deadline_in_days: 30, accepts_returns: true })).summary.warnings, 0);
});
test('warning: weight and dimensions', () => {
  has(good({ weight: '1.2' }), 'weight_without_unit');
  has(good({ weight: '-1', item_weight_unit: 'kg' }), 'invalid_weight');
  has(good({ length: '10', width: '5' }), 'invalid_dimensions');
  has(good({ length: '10' , dimensions_unit: 'cm'}), 'invalid_dimensions');
  has(good({ dimensions: { length: '10', unit: 'cm' } }), 'invalid_dimensions', 'dimensions');
  has(good({ dimensions: { length: '10', width: '5', depth: '2', unit: 'cm' } }), 'invalid_dimensions', 'dimensions');
  assert.equal(check(good({ dimensions: { length: '10', width: '5', unit: 'cm' } })).summary.warnings, 0);
});
test('warning: invalid_boolean', () => { has(good({ accepts_returns: 'yes' }), 'invalid_boolean'); has(good({ is_eligible_search: 'True' }), 'invalid_boolean'); });
test('warning: checkout dependencies', () => {
  has(good({ is_eligible_checkout: true, is_eligible_search: false }), 'checkout_without_search');
  const rep = check(good({ is_eligible_checkout: true }));
  assert.equal(find(rep, 'checkout_missing_policy').length, 2);
});
test('warning: variant problems', () => {
  has(good({ variant_dict: { color: 'Red' } }), 'variant_dict_ignored');
  has(good({ variant_dict: '{bad' }), 'invalid_variant_dict');
  has(good({ group_id: 'G', listing_has_variations: true, variant_dict: { color: '' } }), 'invalid_variant_dict');
  const rep = check([
    good({ item_id: 'a', group_id: 'G', listing_has_variations: true, variant_dict: { color: 'Red' } }),
    good({ item_id: 'b', group_id: 'G', listing_has_variations: true, variant_dict: { size: 'M' } }),
    good({ item_id: 'c', group_id: 'G' })
  ]);
  assert.equal(find(rep, 'inconsistent_option_names').length, 1);
  assert.equal(find(rep, 'missing_listing_has_variations').length, 1);
  has(good({ item_id: 'a', group_id: 'G', listing_has_variations: true, variant_dict: { color: 'Red' }, color: 'Blue' }), 'variant_attribute_contradiction');
});
test('warning: title/description limits and html', () => {
  has(good({ title: 'x'.repeat(151) }), 'title_too_long');
  has(good({ description: 'x '.repeat(2600) }), 'description_too_long');
  has(good({ description: 'Nice <b>mug</b> with a handle and a long description for all of you.' }), 'html_in_description');
});
test('warning: insecure_url, image_not_direct, invalid additional images, optional urls', () => {
  has(good({ url: 'http://example.com/p' }), 'insecure_url', 'url');
  has(good({ image_url: 'https://example.com/page.html' }), 'image_not_direct');
  has(good({ additional_image_urls: 'https://example.com/a.jpg, /b.jpg' }), 'invalid_additional_image');
  has(good({ return_policy: 'returns' }), 'invalid_optional_url');
});
test('warning: alias_conflict when both names present', () => {
  const rep = FC.analyze(JSON.stringify([Object.assign(good(), { id: 'other' })]));
  assert.ok(find(rep, 'alias_conflict').length);
});
test('quality suggestions are category quality with null specRef', () => {
  const rep = check(good({ description: 'Short text.', title: 'CERAMIC MUG' }));
  const s = rep.issues.filter(i => i.severity === 'suggestion');
  assert.ok(s.length > 3);
  assert.ok(s.every(i => i.category === 'quality' && i.specRef === null));
  for (const c of ['thin_description', 'title_all_caps', 'missing_gtin_mpn', 'missing_product_category', 'missing_condition', 'missing_shipping_price', 'no_additional_images', 'no_review_data', 'missing_accepts_returns', 'missing_return_policy']) assert.ok(codes(rep).includes(c), c);
});
test('quality: apparel, home, same-as-title, no variant detail, mixed currency, duplicates, image extension', () => {
  assert.ok(codes(check(good({ title: 'Cotton shirt' }))).includes('missing_apparel_attribute'));
  assert.ok(codes(check(good({ title: 'Oak table' }))).includes('missing_material'));
  assert.ok(codes(check(good({ title: 'Mug', description: 'Mug' }))).includes('description_same_as_title'));
  assert.ok(codes(check(good({ group_id: 'G', listing_has_variations: true, variant_dict: { color: 'Teal' } }))).includes('title_no_variant_detail'));
  assert.ok(codes(check([good(), good({ item_id: 'B', price: '5.00 EUR' }), good({ item_id: 'C' })])).includes('mixed_currencies'));
  assert.ok(codes(check([good(), good({ item_id: 'B' })])).includes('duplicate_title_ungrouped'));
  assert.ok(codes(check(good({ image_url: 'https://example.com/img/123' }))).includes('image_no_extension'));
});
test('spec issues carry a specRef built from the rules source URL', () => {
  const rep = check(good({ price: 'x' }));
  assert.ok(find(rep, 'invalid_price')[0].specRef.startsWith(FC.RULES.meta.source_url + '#'));
});
