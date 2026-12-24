/*
 * Field rules for the OpenAI / ChatGPT product feed schema (Agentic Commerce docs).
 * PURE DATA. Every field, type, requirement, enum and limit below is taken from the
 * official page listed in meta.source_url, as read on meta.accessed. Nothing is invented:
 * where the page is unclear, the point is listed in meta.ambiguities instead of guessed.
 * The tool's own quality heuristics (thin description, etc.) are NOT in this file;
 * they live in feedcheck.js and are labelled as heuristics there.
 *
 * UMD: window.ACP_FEED_RULES in the browser, module.exports in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ACP_FEED_RULES = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SRC = 'https://developers.openai.com/commerce/specs/file-upload/products';

  return {
    meta: {
      title: 'OpenAI product feed schema (Stable)',
      source_url: SRC,
      source_markdown_url: SRC + '.md',
      also_served_at: 'https://developers.openai.com/commerce/specs/feed',
      related_urls: [
        'https://developers.openai.com/commerce/guides/submit-product-feeds',
        'https://developers.openai.com/commerce/guides/overview',
        'https://developers.openai.com/commerce/llms.txt'
      ],
      accessed: '2026-12-23',
      version_note: 'Rules follow the "Stable" tab. A "Draft" tab exists and is described by OpenAI as "published for planning and feedback only"; it is not used here.',
      scope: 'Discovery feed (search). Ads and checkout fields are checked only for format and stated dependencies, because both need separately enabled integrations.',
      not_stated_in_source: [
        'Maximum file size, row count or upload limits: not stated on the schema page or the Submit product feeds guide.',
        'Refresh cadence: not stated. The guide says deliveries are full snapshots via manual upload, hosted HTTPS URL, or SFTP.',
        'An explicit list of accepted file formats: the page refers to CSV, TSV and JSONL (examples are JSONL) but does not publish a format list. This tool accepts CSV, TSV, JSON array and JSONL.'
      ],
      ambiguities: [
        'Title (150) and description (5,000) limits are phrased as "aim for at most", not as hard rejections. This tool reports them as spec warnings, not errors.',
        'How to write target_countries (an array) in a CSV/TSV cell is not shown. The page says JSON objects in CSV/TSV cells must be serialized as JSON. This tool accepts a JSON array (["US"]) or a comma-separated list (US,CA).',
        'Alias precedence: the page says "the enable_ flags win over their is_eligible_ names" and "return_window wins over return_deadline_in_days", i.e. the legacy alias wins in those two cases, the opposite of item_id/group_id/is_ads_eligible. This tool follows the text as written and warns when both names are present.',
        'image_url: the page asks for "a direct image URL, such as a JPEG or PNG" but does not list required extensions. This tool only warns when the URL path clearly points to a non-image file.',
        'Fractional digits: the page says "no more fractional digits than the currency permits. For USD, use two decimal places." It does not publish a per-currency table; this tool uses ISO 4217 minor units for a short list of common currencies (see currency_minor_units) and skips the digit check for others.',
        'Placeholders: the page says do not use placeholder strings such as null, unknown or n/a. It does not give a complete list; this tool flags a short list (see placeholder_values).'
      ]
    },

    // requirement: required | conditional | optional | setup_required
    // severity_if_invalid: 'error' = row rejected or required data unusable; 'warning' = value ignored / not used.
    fields: {
      // Basic product data (section #basic-product-data). "Include the nine required fields ... and the required target_countries field"
      item_id:      { type: 'string', requirement: 'required', section: 'basic-product-data', aliases: ['id', 'sku'], note: 'Stable ID, unique per item or variant within your feed.' },
      title:        { type: 'string', requirement: 'required', section: 'basic-product-data', soft_max_length: 150, note: 'Product name, including the selected variant when relevant. Aim for at most 150 characters.' },
      description:  { type: 'string', requirement: 'required', section: 'basic-product-data', soft_max_length: 5000, plain_text: true, note: 'Factual product description, plain text. Aim for at most 5,000 characters.' },
      url:          { type: 'url', requirement: 'required', section: 'basic-product-data', note: 'Product detail page, with the variant selected when possible. Publicly accessible.' },
      brand:        { type: 'string', requirement: 'required', section: 'basic-product-data', no_placeholder: true, note: 'Product brand as shown on the product page. Use a real brand, not placeholders.' },
      seller_name:  { type: 'string', requirement: 'required', section: 'basic-product-data', no_placeholder: true, note: 'Name of the seller supplying this offer. Required on each row.' },
      image_url:    { type: 'url', requirement: 'required', section: 'basic-product-data', image: true, note: 'Main product image showing this variant. Direct image URL such as JPEG or PNG. Publicly accessible.' },
      availability: { type: 'enum', requirement: 'required', section: 'basic-product-data', enum: 'availability', note: 'Omitted, empty, or unrecognized values reject the row. Use unknown explicitly when stock status is unavailable.' },
      price:        { type: 'money', requirement: 'required', section: 'basic-product-data', positive: true, note: 'Regular item price in major currency units, e.g. 79.99 USD. Positive for discovery.' },
      target_countries: { type: 'country_list', requirement: 'required', section: 'geo-tagging', note: 'Uppercase ISO 3166-1 alpha-2 codes. Shared format currently represents US, CA, MX. Standard uploads use ["US"]. Omitted or empty does not mean worldwide.' },

      // OpenAI flags
      is_eligible_search: { type: 'boolean', requirement: 'optional', section: 'openai-flags', aliases: ['enable_search'], default: true, note: 'Omitted or empty: true. false also disables checkout.' },

      // Variants (#variants)
      group_id:               { type: 'string', requirement: 'conditional', condition: 'variants', section: 'variants', aliases: ['item_group_id'], note: 'Stable parent-listing ID shared by all variants; must differ from each item_id.' },
      listing_has_variations: { type: 'boolean', requirement: 'conditional', condition: 'variants', section: 'variants', note: 'Set true on every variant row.' },
      variant_dict:           { type: 'string_map', requirement: 'conditional', condition: 'variants', section: 'variants', note: 'Option name -> selected value. Requires listing_has_variations=true and group_id different from item_id; otherwise ignored. Nonempty keys and values. Same option names across a group; unique option combinations.' },
      offer_id:               { type: 'string', requirement: 'optional', section: 'variants', unique: true, note: 'Stable offer ID, unique within the feed. Never include price in an offer ID.' },
      gtin:                   { type: 'gtin', requirement: 'optional', section: 'variants', gtin_lengths: [8, 12, 13, 14], note: 'Exactly 8, 12, 13 or 14 digits with a valid check digit. No spaces or dashes. Do not submit ISBN-10.' },
      mpn:                    { type: 'string', requirement: 'optional', section: 'variants', note: 'Manufacturer part number. Submit with brand; do not invent one to replace a missing GTIN.' },

      // Item information (#item-information)
      condition:        { type: 'enum', requirement: 'optional', section: 'item-information', enum: 'condition', note: 'Omitted may be treated as new; always specify used or refurbished.' },
      product_category: { type: 'string', requirement: 'optional', section: 'item-information', note: 'Category path, broad to specific, separated by ">".' },
      material:         { type: 'string', requirement: 'optional', section: 'item-information' },
      color:            { type: 'string', requirement: 'optional', section: 'item-information' },
      size:             { type: 'string', requirement: 'optional', section: 'item-information' },
      gender:           { type: 'enum', requirement: 'optional', section: 'item-information', enum: 'gender', note: 'Unrecognized: no gender supplied.' },
      age_group:        { type: 'enum', requirement: 'optional', section: 'item-information', enum: 'age_group', note: 'Unrecognized: no age group supplied.' },
      dimensions:       { type: 'dimensions_object', requirement: 'optional', section: 'item-information', note: 'Positive decimal strings for at least two of length/width/height, plus unit (in, cm, ft, m, mm). No other keys. Empty object is invalid.' },
      length:           { type: 'positive_decimal', requirement: 'optional', section: 'item-information', requires: ['dimensions_unit'] },
      width:            { type: 'positive_decimal', requirement: 'optional', section: 'item-information', requires: ['dimensions_unit'] },
      height:           { type: 'positive_decimal', requirement: 'optional', section: 'item-information', requires: ['dimensions_unit'] },
      dimensions_unit:  { type: 'enum', requirement: 'conditional', condition: 'separate dimension fields', section: 'item-information', enum: 'dimension_unit' },
      weight:           { type: 'positive_decimal', requirement: 'optional', section: 'item-information', requires: ['item_weight_unit'], note: 'Net product weight without packaging.' },
      item_weight_unit: { type: 'enum', requirement: 'conditional', condition: 'weight', section: 'item-information', enum: 'weight_unit' },

      // Media
      additional_image_urls: { type: 'url_list', requirement: 'optional', section: 'media', note: 'Array of URLs (JSONL) or comma-separated string (CSV). Invalid URLs are omitted. No spaces or semicolons as separators.' },

      // Price & promotions
      sale_price: { type: 'money', requirement: 'optional', section: 'price--promotions', note: 'Greater than zero, strictly less than price, same currency; otherwise not used.' },

      // Merchant info
      seller_url: { type: 'url', requirement: 'optional', section: 'merchant-info' },

      // Fulfillment
      shipping_price: { type: 'money', requirement: 'optional', section: 'fulfillment', nonnegative: true, note: 'Same currency as price. Omitted means unknown, not free.' },
      shipping:       { type: 'shipping_tuple', requirement: 'setup_required', section: 'fulfillment', note: 'Exactly country:region:service_class:price. Requires feed-specific setup. Do not send both shipping and shipping_price for the same charge.' },

      // Returns
      accepts_returns:         { type: 'boolean', requirement: 'optional', section: 'returns' },
      return_deadline_in_days: { type: 'positive_integer', requirement: 'optional', section: 'returns', aliases: ['return_window'], note: 'Supply only with accepts_returns=true.' },
      return_policy:           { type: 'url', requirement: 'optional', section: 'returns' },

      // Reviews
      review_count: { type: 'nonnegative_integer', requirement: 'optional', section: 'reviews-and-qa' },
      star_rating:  { type: 'rating', requirement: 'optional', section: 'reviews-and-qa', min: 0, max: 5, max_decimals: 2, note: 'Pair with a matching positive review_count.' },

      // Additional supported data (requires setup)
      marketplace_seller: { type: 'string', requirement: 'setup_required', section: 'additional-supported-data' },
      size_system:        { type: 'enum', requirement: 'setup_required', section: 'additional-supported-data', enum: 'size_system' },
      store_review_count: { type: 'nonnegative_integer', requirement: 'setup_required', section: 'additional-supported-data' },
      store_star_rating:  { type: 'rating', requirement: 'setup_required', section: 'additional-supported-data', min: 0, max: 5, max_decimals: 2 },
      accepts_exchanges:  { type: 'boolean', requirement: 'setup_required', section: 'additional-supported-data' },
      is_digital:         { type: 'boolean', requirement: 'setup_required', section: 'additional-supported-data' },

      // Ads
      is_ads_eligible: { type: 'boolean', requirement: 'conditional', condition: 'Ads processing', section: 'ads', aliases: ['is_eligible_ads'] },
      ads_metadata:    { type: 'string_map', requirement: 'optional', condition: 'Ads', section: 'ads' },

      // Checkout
      is_eligible_checkout:  { type: 'boolean', requirement: 'conditional', condition: 'checkout opt-in', section: 'checkout', aliases: ['enable_checkout'], note: 'Only takes effect when search eligibility is true and checkout is enabled for the integration.' },
      seller_privacy_policy: { type: 'url', requirement: 'conditional', condition: 'checkout', section: 'checkout' },
      seller_tos:            { type: 'url', requirement: 'conditional', condition: 'checkout', section: 'checkout' }
    },

    enums: {
      availability:   ['in_stock', 'out_of_stock', 'pre_order', 'backorder', 'unknown'],
      condition:      ['new', 'refurbished', 'used'],
      gender:         ['male', 'female', 'unisex'],
      age_group:      ['newborn', 'infant', 'toddler', 'kids', 'adult'],
      dimension_unit: ['in', 'cm', 'ft', 'm', 'mm'],
      weight_unit:    ['g', 'kg', 'oz', 'lb'],
      size_system:    ['US', 'UK', 'EU', 'DE', 'FR', 'JP', 'CN', 'IT', 'BR', 'MEX', 'AU']
    },

    // "the shared format currently represents US, CA, and MX. Standard uploads use ["US"]"
    countries_in_shared_format: ['US', 'CA', 'MX'],

    // Aliases. winner = name used when both are present, as the page states it (see ambiguities).
    aliases: [
      { alias: 'id',              canonical: 'item_id',                 winner: 'item_id' },
      { alias: 'sku',             canonical: 'item_id',                 winner: 'item_id' },
      { alias: 'item_group_id',   canonical: 'group_id',                winner: 'group_id' },
      { alias: 'enable_search',   canonical: 'is_eligible_search',      winner: 'enable_search' },
      { alias: 'enable_checkout', canonical: 'is_eligible_checkout',    winner: 'enable_checkout' },
      { alias: 'is_eligible_ads', canonical: 'is_ads_eligible',         winner: 'is_ads_eligible' },
      { alias: 'return_window',   canonical: 'return_deadline_in_days', winner: 'return_window' }
    ],

    // Compatibility notes: Custom_variant1_category / Custom_variant1_option (and 2, 3), plus lowercase aliases.
    legacy_variant_pairs: { max: 3, category: 'Custom_variant{n}_category', option: 'Custom_variant{n}_option' },

    formats: {
      money: 'amount CURRENCY: decimal amount in major units, one space, uppercase 3-letter ISO 4217 code. Decimal point; no thousands separators or exponent notation.',
      boolean: 'JSON true/false, or lowercase strings "true"/"false" in delimited files.',
      url: 'Absolute HTTP or HTTPS URL; HTTPS preferred.',
      encoding: 'UTF-8.',
      identifiers: 'Keep identifiers as strings to preserve leading zeros.',
      csv_quoting: 'Quote cells containing commas, quotes or newlines; double embedded quotes. JSON objects in CSV/TSV cells must be serialized as JSON.',
      empty: 'Omitted field, JSON null, or empty delimited cell supplies no value. An empty value does not mean zero or false.'
    },

    // Spec: "Do not use placeholder strings such as null, unknown, or n/a; unknown is valid only where explicitly listed."
    placeholder_values: ['null', 'unknown', 'n/a', 'na', 'none', 'undefined', '-'],

    // Not from the OpenAI page: ISO 4217 minor units, used for the "no more fractional digits than the currency permits" rule.
    currency_minor_units_source: 'ISO 4217 (SIX Group list); not part of the OpenAI page',
    currency_minor_units: {
      USD: 2, CAD: 2, MXN: 2, EUR: 2, GBP: 2, AUD: 2, NZD: 2, CHF: 2, SEK: 2, NOK: 2, DKK: 2, PLN: 2,
      INR: 2, CNY: 2, HKD: 2, SGD: 2, BRL: 2, ZAR: 2, TWD: 2, HUF: 2,
      JPY: 0, KRW: 0, CLP: 0, ISK: 0, VND: 0,
      KWD: 3, BHD: 3, OMR: 3, JOD: 3, TND: 3
    }
  };
});
