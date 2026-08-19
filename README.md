# DeepDiff

**Paste two JSON blobs and instantly see a color-coded deep diff — added, removed, changed, and type-changed keys highlighted with JSON-path breadcrumbs.**

Not a noisy line diff. DeepDiff parses both sides into real JSON and walks the two trees in parallel, so a re-ordered object key is *not* flagged as a change and a value buried ten levels deep still is.

**[▶ Live demo](https://dukotah.github.io/deepdiff/)**

---

## Why

Developers constantly compare JSON — API payloads, config files, database records. Generic line-diff tools produce noisy output that misses structural changes and screams "different" the moment two keys swap order. True *deep* structural diff (key-aware, type-aware, with path breadcrumbs) is surprisingly rare in a clean, free, browser-based tool.

## Features

- **Structural, not line-based.** Reordered keys are equal; deeply nested changes are found.
- **Four precise statuses per node** — `added` (green), `removed` (red), `changed` (amber), and `type-changed` (purple, e.g. the string `"2"` vs the number `2` — a classic config bug).
- **JSON-path breadcrumbs.** Every changed node shows its exact path like `$.profile.tags[2]`. Click any path to copy it.
- **Positional array diffing** with container roll-up tints so you can spot which subtree moved at a glance.
- **Live as you type**, with friendly line/column parse errors and a caret pointing at the problem.
- **Filter & focus** — hide unchanged nodes, or show only added / removed / changed.
- **Shareable links, privately.** "Copy share link" encodes both blobs into the URL *hash* (the part after `#`), which browsers never send to a server.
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
src/diff.js        the deep-diff engine (parse-tree walk + classification)
src/parse.js       safe JSON parsing with line/column error reporting
src/format.js      value previews, status metadata, summary lines
src/share.js       base64url URL-hash encode/decode (client-side share links)
data/examples.js   ready-to-load sample pairs
styles/main.css    styling
test/*.test.mjs    node:test suites
```

## Run tests locally

```bash
node --test
```

## License

MIT © 2026 Dukotah — part of the [Dukotah toolkit](https://github.com/Dukotah).
