# Agent-Ready Feed Checker

Check whether your product feed is ready for AI shopping agents. Upload a feed (the file that lists your products). Get a list of what to fix.

Web page: https://kunal-martech.github.io/agent-ready-feed-checker/

![Agent-Ready Feed Checker showing sample results](docs/screenshot.png)

*Sample data. Runs entirely in your browser.*

## What it is

A free tool that reads your product feed file and compares it with OpenAI's published product feed schema. It tells you:

- which required fields are missing or wrong;
- which optional fields will probably be ignored (for example, a barcode with a wrong check digit);
- which extra details would make your listings more useful.

It reads CSV, TSV, JSON and JSONL files. It also understands the product exports from Shopify and WooCommerce and converts them for you. See [docs/mapping.md](docs/mapping.md).

## Why it matters

OpenAI's Agentic Commerce docs say ChatGPT can use product feeds, and other retail and public web sources, for product discovery. A feed is structured catalog data. If a required field is missing, a row can be rejected. For example, the spec says a missing, empty or unrecognized `availability` value rejects the row.

The feed does not update a cart or confirm a purchase. The docs say your live website still checks the current offer when a customer acts.

To submit a feed, OpenAI's guide says you verify your business identity in Business Hub, then upload by manual upload, a hosted HTTPS URL, or SFTP.

## What it checks against

OpenAI's "Product feed schema" (Stable version):

- Source: https://developers.openai.com/commerce/specs/file-upload/products
- Accessed: 2026-12-23

The page has a Stable version and a Draft version. The tool follows the Stable version only. The spec may change. Check the source for the latest rules.

**This is not an official OpenAI tool. Passing every check does not guarantee that OpenAI will accept your feed or show your products.** The spec itself says eligibility does not guarantee display.

## Quick start

### Web page

1. Open https://kunal-martech.github.io/agent-ready-feed-checker/
2. Choose your feed file, or try a sample feed.
3. Enter your store URL, currency and seller name if you uploaded a Shopify or WooCommerce export.
4. Read the fix list. Download the issues as CSV if you want.

### Command line

Needs Node.js 18 or newer. No packages to install.

```
node bin/feedcheck.js feed.csv --store-url https://www.example.com --currency USD --seller "Example Store"
```

Options:

```
node bin/feedcheck.js [options] [file]
```

| Flag | What it does |
|---|---|
| `--format auto\|csv\|tsv\|json\|jsonl` | File format. Default: auto. |
| `--source auto\|openai\|shopify\|woocommerce` | Feed layout. Default: auto. |
| `--store-url` | Your store URL. Used to build product links for Shopify and WooCommerce exports. |
| `--currency` | Three-letter currency code, for example USD. Used for Shopify and WooCommerce exports. |
| `--seller` | Seller name. Used for Shopify and WooCommerce exports. |
| `--countries US,CA` | Target countries, comma-separated. Default: US. |
| `--json` | Print the full report as JSON. |
| `--csv out.csv` | Write the issues to a CSV file. |
| `-h`, `--help` | Help. |
| `-v`, `--version` | Version. |

With no file, or `-`, it reads from stdin.

Exit codes: 0 means no errors. 1 means errors were found, or some rows could not be read and were skipped (parse errors). 2 means bad input or usage.

Run the tests:

```
npm test
```

The suite has 124 tests. They use no dependencies. All pass on Node v25.9.0. The package declares Node 18 or newer.

Speed: a synthetic 10,000-row CSV (2.48 MB) took about 0.3 seconds to parse, map and check (350, 344 and 297 ms in three runs, Apple M1, Node v25.9.0). This excludes CLI startup and file reading.

## How to read the results

Every issue has one of three levels.

| Level | Meaning | Examples |
|---|---|---|
| Error | A required field is missing or invalid. The row may be rejected. | Empty `title`. Bad `availability` value. Price with no currency. Duplicate `item_id` or `offer_id`. |
| Warning | An optional field is invalid, so it will probably be ignored. Or the spec's advice is not followed. | Bad GTIN (barcode) check digit. `sale_price` not lower than `price`. HTML in `description`. `http` instead of `https`. Unknown currency code. A link to a local or private address. An `offer_id` that contains the price. |
| Suggestion | Not a spec rule. This tool's own opinion on what would help. | Short description. No GTIN (barcode) or MPN (manufacturer part number). No extra images. No return policy. |

Suggestions are labelled as such in the results. They are not requirements.

### Scores

The scores are this tool's own heuristic. They are not OpenAI's scores.

- Each product starts at 100.
- Minus 25 per error, minus 5 per warning, minus 2 per suggestion. Minimum 0.
- **Overall score**: average of the product scores.
- **Spec score**: the percent of products with no errors.
- **Quality score**: average of (100 minus 5 per suggestion, minimum 0).

Sample feeds in `samples/` (run with `--store-url https://www.example.com --currency USD --seller "Example Store"`):

| Sample | Products | Overall | Spec score | Quality | Errors / warnings / suggestions |
|---|---|---|---|---|---|
| openai-clean.jsonl | 6 | 100 | 100% | 100 | 0 / 0 / 0 |
| openai-problems.csv | 8 | 39 | 25% | 52 | 13 / 13 / 77 |
| shopify-export.csv | 4 | 81 | 100% | 53 | 0 / 0 / 38 |
| woocommerce-export.csv | 4 | 68 | 75% | 51 | 2 / 0 / 39 |

A high score means "fewer problems found by this tool". It does not predict approval or ranking.

## Other checks and hints

- **File encoding**: if the file is not valid UTF-8, the tool warns you, because the spec requires UTF-8.
- **Unreadable rows**: rows that cannot be parsed are skipped and listed. The CLI then exits with code 1.
- **Semicolon CSV**: if the header uses `;` between columns (common in some regions), the tool reads it that way and tells you to export a comma CSV for the upload.
- **Google Merchant feeds**: if the columns are `link` and `image_link`, the tool reads them as `url` and `image_url` and notes that other Google columns may need converting.
- **Currency**: an unrecognised currency code on `price` is a warning.
- **Private links**: a URL that points to a local or private address is a warning, because the spec needs public links.
- **`offer_id`**: duplicates are errors. An `offer_id` that contains the price is a warning, because the ID should not change when the price does.

## Shopify and WooCommerce

Upload the standard product export CSV. Seller name and target countries are not in these exports, so give them with `--seller` and `--countries`. The tool maps the columns to the spec fields and lists what it did.

- **Shopify**: rows with the same Handle are merged into one product. Variants become separate items in one group. HTML in the description is stripped. If the export does not track inventory for a variant (the Variant Inventory Tracker column is blank or missing), stock is set to `in_stock` and a note says so.
- **WooCommerce**: variable parent rows are not emitted. Their variations are. The export has no permalink, so the product URL is built from your store URL and the product ID. Export permalinks if you can. Products that are not published (Published = FALSE in older exports, or draft, private or pending status) get a note, because they probably should not be in a feed.

Some fields are not in either export. You must supply them: store URL, currency, seller name and target countries. The tool will say when it used a default.

Full column-by-column rules: [docs/mapping.md](docs/mapping.md).

## Privacy

Everything runs on your machine. The web page checks your file inside your browser. The CLI reads a local file. The checking code makes no network calls, and your feed is sent nowhere. The tool has no runtime dependencies. The only network request is in the web page: the sample buttons fetch sample files from the same site as the page. Your own files are never uploaded.

## Limitations

- It checks format and stated rules only. It cannot check that your URLs load, that images exist, or that prices match your live site.
- It does not check the Ads or checkout integrations beyond format and the dependencies stated in the spec. Those need separately enabled integrations.
- File size, row count and refresh limits are not stated in the spec pages read, so the tool does not check them.
- The spec's 150-character title and 5,000-character description limits are phrased as "aim for". They are reported as warnings.
- A few details are ambiguous in the spec, such as how to write `target_countries` in a CSV cell. The tool's choices are listed in `docs/lib/acp-feed-rules.js`.
- Shopify and WooCommerce mapping covers the standard export columns only. Custom columns are listed as unmapped.
- Product notes and risks: [docs/product-notes.md](docs/product-notes.md).

Why the tool is built this way: see [docs/decisions.md](docs/decisions.md).

## Licence

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 Kunal Yadav.
