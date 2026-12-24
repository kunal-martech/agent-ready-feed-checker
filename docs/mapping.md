# Shopify and WooCommerce mapping

The checker converts platform exports into the spec's field names before it checks them. This page lists every rule. It only maps where the meaning is clear.

Spec: https://developers.openai.com/commerce/specs/file-upload/products (accessed 2026-12-23).

Two values are not in either export. Pass them in:

- `--store-url`, `--currency`, `--seller` and `--countries` on the CLI. The web page has matching boxes.

## Shopify (product export CSV)

### Grouping rows

| Source column(s) | Spec field | Rule | Notes |
|---|---|---|---|
| Handle | (grouping) | Rows with the same Handle are one product. | Continuation rows carry only image or variant data. They are merged. |
| Title, Body (HTML), Vendor, Product Category, Type | (product-level) | Taken from the first row of the Handle. | |
| Image Src (extra rows) | additional_image_urls | Extra Image Src values are added. | |

### Field mapping

| Source column(s) | Spec field | Rule | Notes |
|---|---|---|---|
| Variant SKU | item_id | Use the SKU. If blank, use Handle + "-" + n. | A note says the SKU is missing. |
| Handle | group_id | Set only when the product has more than one variant. | Also sets listing_has_variations to true. |
| Option1 Name / Option1 Value to Option3 | variant_dict | Build name/value pairs. Skip the name "Title" and the value "Default Title". | |
| Title, option values | title | Title. For variants, Title + " - " + option values joined with " / ". | |
| Body (HTML) | description | Strip HTML tags. | A note says HTML was stripped. The spec asks for plain text. |
| Vendor | brand | Copied. | |
| Variant Price, `--currency` | price | Amount + space + currency. | With no currency, only the amount is emitted. A note says to set the currency. The check then flags it. |
| Variant Compare At Price, Variant Price | price, sale_price | If Compare At is greater than Price: price = Compare At, sale_price = Variant Price. | Otherwise no sale_price. |
| Variant Barcode | gtin | Mapped only if all digits and length is 8, 12, 13 or 14. | A leading apostrophe is removed first. Otherwise not mapped. A note says why. |
| `--store-url`, Handle | url | store URL + "/products/" + Handle. | The export has no variant ID, so the link does not select the variant. A note says so. With no store URL, url is empty and a required-field error says to set it. |
| Variant Image, Image Src | image_url | Variant Image, else the first Image Src. | |
| Variant Inventory Qty, Variant Inventory Policy | availability | Qty > 0: in_stock. Qty <= 0 and policy "continue": backorder. Qty <= 0 and policy "deny": out_of_stock. Column absent or blank: unknown. | A note says when unknown is used. |
| Variant Inventory Tracker | availability | Blank, or the column is absent: inventory is not tracked, so availability is in_stock whatever the Qty says. | A note counts these variants. Shopify exports 0 for untracked variants, which is not out of stock. |
| Variant Grams | weight, item_weight_unit | Positive grams mapped with unit "g". | A note says Shopify grams is a shipping weight; the spec asks for net weight. |
| Product Category, Type | product_category | Product Category, else Type. | A Product Category that is a taxonomy ID (matches `aa-1-2`) is not a text path: product_category is left empty and a note says so. |
| Status | (note only) | Draft or archived products get a note. | They probably should not be in a feed. Older exports have Published and no Status: Published = FALSE gets the same kind of note. |
| `--seller` | seller_name | Copied. | Empty gives a required-field error. |
| `--countries` | target_countries | Copied. Default is US. | A note says the default was used. |

## WooCommerce (product export CSV)

### Which rows become items

| Source column(s) | Spec field | Rule | Notes |
|---|---|---|---|
| Type = simple | (item) | One item per row. | |
| Type = variable | (none) | Parent rows are not emitted. | They are not purchasable. They supply description, brand, category and images to their variations. |
| Type = variation | (item) | One item per variation. | Linked to its parent through the Parent column ("id:123" or the parent SKU). |
| Type = external or grouped | (none) | Skipped. | A note says so. |

### Field mapping

| Source column(s) | Spec field | Rule | Notes |
|---|---|---|---|
| SKU, ID | item_id | SKU, else "woo-" + ID. | |
| Parent | group_id | Parent SKU, else "woo-" + parent ID. | Variations only. Also sets listing_has_variations to true. |
| Attribute N name, Attribute N value(s) | variant_dict | Name/value pairs from the variation row. | |
| Name | title | Copied. | |
| Description, Short description | description | Description with HTML stripped. Else Short description. Else the parent's. | |
| Regular price, Sale price, `--currency` | price, sale_price | Regular price is price. Sale price is sale_price. Currency appended. | Same currency rule as Shopify. |
| In stock?, Backorders allowed? | availability | In stock? = 1: in_stock. = 0: out_of_stock, unless Backorders allowed? is 1 or "notify": backorder. A value of "backorder": backorder. Blank: unknown. | |
| Images | image_url, additional_image_urls | First image is image_url. The rest are additional_image_urls. | Comma-separated in the export. |
| `--store-url`, ID | url | store URL + "/?p=" + ID. | The export has no permalink. "?p=ID" is a WordPress fallback and may not redirect on every setup. Export permalinks if you can. |
| Weight (unit) | weight, item_weight_unit | Unit read from the header brackets if the spec allows it: kg, g, lb, oz. "lbs" becomes lb. | A note says Woo weight is a shipping weight; the spec asks for net weight. |
| Length, Width, Height (unit) | length, width, height, dimensions_unit | Unit read from the header brackets if the spec allows it: cm, mm, in, m, ft. | Mapped only when at least two of the three are filled on the row. Otherwise skipped, with a note (the spec needs two). |
| Brands | brand | Copied if the column exists. | Else empty. A required-field error says to add a brand. |
| Categories | product_category | First entry. | WooCommerce already uses ">" for hierarchy. |
| Published | (note only) | -1 is draft, 0 is private, 2 is pending. | A note counts them. The rows are still emitted, as with Shopify drafts. |
| `--seller` | seller_name | Copied. | Empty gives a required-field error. |
| `--countries` | target_countries | Copied. Default is US. | A note says the default was used. |

## Unmapped columns

Any column not listed here is left out. The tool shows one feed-level note listing them. It is not counted as an issue.

## Input hints

- A header line with `;` and no `,` or tab is parsed with `;`. A note says to export as comma CSV.
- Short rows are padded with empty cells. A parse warning names the line.
- OpenAI-format files with `link` and `image_link` columns get a "Google Merchant feed" note. `link` is read as url and `image_link` as image_url when url and image_url are empty. Nothing else is converted.
- A file with no recognised spec columns gets a note.
