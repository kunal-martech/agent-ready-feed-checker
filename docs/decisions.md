# Decision log: agent-ready-feed-checker

Six product decisions behind this checker. Each one lists the problem, the options, the choice and the cost. Metrics are proposed. None has been measured, because the tool collects no usage data.

## 1. Run in the browser only, with no server

- **Context:** Store owners and agencies hold product catalogs and client data. They may not be allowed to upload it to a third party.
- **Options considered:** (a) a hosted service that receives the feed; (b) a browser page plus a command line, both running locally.
- **Chosen:** Browser and CLI only. The page checks the file inside the browser. The checking code makes no network calls.
- **Why:** Nothing is uploaded, so there is no data to protect. There is also no server to run.
- **Trade-off accepted:** The tool cannot check that URLs load, that images exist, or that prices match the live site. Those need network calls. It also keeps no usage data, so we cannot see how it is used.
- **How we'd measure it (proposed):** Share of test users who say they would use it on a real client feed. Time from file selected to fix list shown.
- **Evidence:** README "Privacy". `docs/product-notes.md` ("Scope", out of scope: anything that needs a network call). The only fetch in `docs/app.js` loads the sample files from the same site.

## 2. Keep the heuristic score apart from spec errors

- **Context:** Owners want one number to track. But only OpenAI can say if a feed is accepted. A single blended score could look like approval.
- **Options considered:** (a) one blended score; (b) separate the spec result from this tool's own opinions.
- **Chosen:** Three issue levels: error, warning and suggestion. Suggestions are labelled as this tool's own opinion. Three scores: overall, spec score (percent of products with no errors) and quality score.
- **Why:** The spec score answers "does it break a rule". The quality score answers "could it be better". They stay separate so opinions do not look like requirements.
- **Trade-off accepted:** The weights are arbitrary: minus 25 per error, minus 5 per warning, minus 2 per suggestion. A high score means "fewer problems found by this tool". It does not predict approval or ranking.
- **How we'd measure it (proposed):** Share of test feeds where the user reaches zero errors in one session.
- **Evidence:** README "How to read the results" and "Scores". Score maths in `docs/lib/feedcheck.js`. Test `score: clean product is 100; error costs 25, warning 5, suggestion 2, floor 0` in `test/report.test.js`.

## 3. Follow the spec text literally, even when aliases look odd

- **Context:** The spec lists old and new names for some fields. When both are present, it says which one wins. In two cases the older name wins, the reverse of the other fields.
- **Options considered:** (a) pick a tidy rule, such as "the canonical name always wins"; (b) follow the page as written.
- **Chosen:** Follow the text. `enable_search` beats `is_eligible_search`. `return_window` beats `return_deadline_in_days`. `item_id` beats `id` and `sku`. The tool warns when both names appear.
- **Why:** The checker is only useful if it matches the source. A tidy rule that differs from the spec would mislead.
- **Trade-off accepted:** The tool may be wrong if the spec text is a typo or changes. The README lists ambiguous points. Rules live in one data file so an update is a small edit.
- **How we'd measure it (proposed):** Share of rules that match the spec on a manual review against the source page.
- **Evidence:** Alias table and notes in `docs/lib/acp-feed-rules.js`. Tests `warning: alias_conflict when both names present` in `test/codes.test.js` and `openai: alias winners follow the spec text` in `test/mapping.test.js`.

## 4. Map untracked Shopify inventory to in_stock

- **Context:** A Shopify export gives a quantity of 0 for variants where inventory is not tracked. A row with no availability value is rejected, so the tool must pick one.
- **Options considered:** (a) trust the quantity, so 0 means out_of_stock; (b) set availability to unknown; (c) treat untracked variants as in_stock and say so.
- **Chosen:** If the Variant Inventory Tracker column is blank or missing, set in_stock. A note counts those variants.
- **Why:** For untracked variants the quantity is not real stock data. Reading 0 as out of stock would mark sellable items as unavailable.
- **Trade-off accepted:** A product that is really sold out, but is not tracked in Shopify, will be labelled in_stock. The user must read the note.
- **How we'd measure it (proposed):** Share of Shopify runs where the user changes availability after reading the note.
- **Evidence:** `docs/mapping.md` (Shopify, Variant Inventory Tracker row). Test in `test/lib-fixes.test.js`: tracker `shopify` gives out_of_stock, while a blank tracker gives in_stock.

## 5. Use warnings, not errors, for "aim for" limits

- **Context:** The spec says to aim for titles of at most 150 characters and descriptions of at most 5,000. It does not say longer text is rejected.
- **Options considered:** (a) treat them as errors; (b) ignore them; (c) report them as warnings.
- **Chosen:** Warnings.
- **Why:** An error says the row may be rejected. The spec does not say that here. A warning says "fix this, but the row may still pass".
- **Trade-off accepted:** A user who only looks at the error count may skip a real problem. If the spec later makes these hard limits, the level must change.
- **How we'd measure it (proposed):** Rule review against the spec each time the spec changes. Share of users who fix warnings as well as errors.
- **Evidence:** `docs/lib/acp-feed-rules.js` (note on the 150 and 5,000 limits). Test `title_too_long` and `description_too_long` in `test/codes.test.js`. README "Limitations".

## 6. Write it in plain JavaScript with no dependencies

- **Context:** The same checking code must run in a web page and on the command line. Users should not have to install packages.
- **Options considered:** (a) a framework and a build step; (b) plain JavaScript shared by both.
- **Chosen:** Plain JavaScript, no runtime dependencies, one library in `docs/lib/` used by both the page and the CLI. Tests use Node's built-in runner.
- **Why:** The page is served as static files, so there is no build to maintain. The CLI works with `node bin/feedcheck.js`. Node 18 or newer is enough.
- **Trade-off accepted:** We hand-write the CSV and JSON parsing and the UI code. Libraries would give us more tested parsing and a richer interface.
- **How we'd measure it (proposed):** Time from file selected to fix list shown. Parse failures on real exports from users. The README reports about 0.3 seconds for a synthetic 10,000-row CSV.
- **Evidence:** `package.json` (no dependencies, `"test": "node --test"`, `"engines": { "node": ">=18" }`). README "Quick start". The 124 tests in `test/`.
