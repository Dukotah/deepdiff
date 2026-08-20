# DeepDiff

**Paste two JSON blobs and instantly see a color-coded deep diff — added, removed, changed, and type-changed keys highlighted with JSON-path breadcrumbs.**

Not a noisy line diff. DeepDiff parses both sides into real JSON and walks the two trees in parallel, so a re-ordered object key is *not* flagged as a change and a value buried ten levels deep still is.

**[▶ Live demo](https://dukotah.github.io/deepdiff/)**

---

## Why

Developers constantly compare JSON — API payloads, config files, database records. Generic line-diff tools produce noisy output that misses structural changes and screams "different" the moment two keys swap order. True *deep* structural diff (key-aware, type-aware, with path breadcrumbs) is surprisingly rare in a clean, free, browser-based tool.

## Features

- **Structural, not line-based.** Reordered keys are equal; deeply nested changes are found.
- **Smart array diffing.** Arrays are matched by *identity*, not by index. Objects that carry an id-like key (`id`, `_id`, `uuid`, `key`, `name`, `sku`) are paired by that key; everything else is matched with a longest-common-subsequence. So a single item prepended to an API list reads as **one `added`**, not a cascade of false "changed" rows — the one place a naive index diff (and DeepDiff v1.0) got it wrong.
- **`moved` detection.** A genuine reorder is reported as `moved: [0] → [2]`, not as a remove + add. Items merely *displaced* by an insert elsewhere are correctly left as `unchanged`.
- **Five precise statuses per node** — `added` (green), `removed` (red), `changed` (amber), `type-changed` (purple, e.g. the string `"2"` vs the number `2` — a classic config bug), and `moved` (blue).
- **Collapsible tree.** Unchanged subtrees fold away by default; changed ones stay open. **Expand all / Collapse unchanged** buttons and a click-to-fold control on every container turn a 200-line document into something navigable.
- **Copy the diff, not just a path.** Export the whole result as a readable unified-by-path block (`~ $.role: "user" -> "admin"`), a Markdown ` ```diff ` block ready for a PR or Slack, or a one-line summary.
- **JSON-path breadcrumbs.** Every changed node shows its exact path like `$.profile.tags[2]`. Click any path to copy it.
- **Dark & light.** Follows your OS by default; a **Theme** toggle pins light / dark / auto (remembered across visits).
- **Load from a file.** Drag a `.json` file onto either panel, or use the file picker — not just paste.
- **Live as you type**, with friendly line/column parse errors and a caret pointing at the problem.
- **Filter & focus** — hide unchanged nodes, or show only added / removed / changed / moved.
- **Shareable links, privately.** "Copy share link" encodes both blobs into the URL *hash* (the part after `#`), which browsers never send to a server. Payloads too large to fit in a URL relabel the button honestly instead of copying a link that restores nothing.
- **Zero backend, zero dependencies, zero build step.** Pure static HTML + ES modules.

## Privacy

There is no server. Parsing, diffing, and rendering all happen in JavaScript in your tab — your JSON never leaves the browser. Safe for diffing sensitive payloads.

## How it works

1. Both inputs are parsed with `JSON.parse`; parse failures surface a line/column and a caret snippet.
2. `src/diff.js` recursively walks both parsed values in parallel, classifying every path as added / removed / changed / type-changed / unchanged, and emits a flat pre-order node list with JSON-path breadcrumbs and rolled-up container summaries.
3. `index.html` renders that node list as an indented, color-coded tree. It is the only file that touches the DOM — all logic lives in the pure `src/*.js` modules, which is why they can be unit-tested under Node.

## Project layout

```
index.html        complete tool UI (imports ES modules from src/)
src/diff.js        the deep-diff engine (parse-tree walk + smart array matching)
src/parse.js       safe JSON parsing with line/column error reporting
src/format.js      value previews, status metadata, summary lines
src/export.js      serialize a diff to text / Markdown / summary for copy-out
src/share.js       base64url URL-hash encode/decode (client-side share links)
data/examples.js   ready-to-load sample pairs
styles/main.css    styling
test/*.test.mjs    node:test suites
```

## Run tests locally

```bash
node --test
```

## Changelog

### v1.1.0 — smart arrays, navigation, and copy-out

The flagship claim was "structural, not a noisy line diff" — but v1.0 paired array elements strictly by index, so a single item added to the front of a list (the most common real API case) produced a cascade of false "changed" rows: exactly the line-diff behavior the tool promised to beat. v1.1 closes that gap and makes the result navigable and portable.

- **Smart array diffing (the headline).** `src/diff.js` now matches array elements by identity — by an id-like key when one is present and unique, otherwise by longest-common-subsequence — instead of by position. A front insert/delete is now one `added`/`removed`, and a keyed reorder + one edit reads as `moved` + `changed`, not a wall of noise.
- **Genuine `moved` detection.** Reorders are reported as `moved: [from] → [to]` via a longest-increasing-subsequence over the matched pairs, so items merely shifted by an insertion elsewhere are *not* mislabeled as moves.
- **Collapsible tree** with default-fold of unchanged subtrees and **Expand all / Collapse unchanged** controls.
- **Copy the diff** as unified-by-path text, a Markdown ` ```diff ` block, or a one-line summary (`src/export.js`).
- **Dark / light / auto theme**, persisted; follows the OS by default.
- **File input + drag-and-drop** to load `.json` files, and an honest relabel of the share button when a payload is too large for a URL.

Tests grew from 104 to 138, all green (`node --test`), including the front-insert, keyed-reorder, genuine-move, and export cases.

## License

MIT © 2026 Dukotah — part of the [Dukotah toolkit](https://github.com/Dukotah).
