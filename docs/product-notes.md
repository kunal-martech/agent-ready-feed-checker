# Product notes

## Problem

OpenAI publishes a product feed schema for ChatGPT product discovery. The spec has required fields, enums, formats and dependencies. Store platforms export products in their own layouts. Store owners have no quick way to see the gap between the two. Errors surface late, inside an upload review.

## Target user

- Owner or marketer of a small or mid-size online store, on Shopify or WooCommerce or a custom catalog.
- Agency staff who prepare feeds for clients.
- Not a developer. Wants a plain list of what to fix, in everyday words.

## Jobs to be done

- When I export my catalog, I want to know if it fits OpenAI's spec, so I can fix it before uploading.
- When rows have problems, I want one grouped fix list ordered by importance, so I know where to start.
- When I use Shopify or WooCommerce, I want the export converted for me, so I do not rebuild columns by hand.
- When I share findings, I want a CSV of issues, so a teammate can fix them.
- When I handle client data, I want nothing uploaded anywhere, so I stay safe on privacy.

## Proposed success metrics

These are proposed. None has been measured.

- Share of test feeds where the user reaches a clean error count (zero errors) in one session.
- Time from file selected to fix list shown.
- Share of runs that use the Shopify or WooCommerce path.
- Issue-code hit rate, to see which rules matter most.
- Share of rules that match the spec on a manual review against the source page.
- Qualitative: users say the fix list is clear enough to act on.

The tool collects no usage data. Metrics would come from user tests or reports, not from the tool.

## Scope

In scope:

- Discovery feed fields in the Stable version of OpenAI's schema.
- CSV, TSV, JSON and JSONL input.
- Shopify and WooCommerce export mapping.
- Web page and CLI.
- Issues in three levels, grouped fix list, CSV export.
- This tool's own score and quality suggestions, labelled as heuristics.

Out of scope:

- Anything that needs a network call: fetching a feed from a web address, checking that links or images load.
- Uploading to OpenAI or any merchant portal.
- Ads and checkout integrations, beyond format and stated dependencies.
- The Draft version of the spec.
- Other platforms and other AI shopping channels.
- Fixing the feed automatically.
- Predicting acceptance, display or ranking.

## Risks

**Spec changes.** The rules follow one dated copy of the spec. OpenAI may change fields, enums or limits. Mitigation: the source URL and access date are shown in the README and on the web page. The JSON report holds both, and the CLI report shows the access date. Rules sit in one data file for easy updates.

**False confidence.** A clean report may be read as "approved". It is not. The tool cannot see live pages, images or prices, and it is not OpenAI's validator. Mitigation: plain disclaimers in the README and the results. The score is labelled as this tool's own estimate.

**Ambiguous spec.** Some points are unclear, such as how to write an array in a CSV cell, and alias precedence. The tool picks a reading and lists it. It may be wrong.

**Mapping guesses.** Export files lack data such as permalinks and variant IDs. The tool fills gaps with stated defaults and notes. Users may not read the notes.

**Heuristic noise.** Quality suggestions are opinions. Users may treat them as requirements. Mitigation: a separate label and a lower score weight.
