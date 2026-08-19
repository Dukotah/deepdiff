// wiring.test.mjs — guards the contract between the DOM glue (src/app.js),
// the markup (index.html), and the stylesheet (styles/main.css). These caught a
// real bug: app.js emitted a container tint class (`container-changed`) that the
// CSS did not define (it defined `node-container-changed`), so the advertised
// "containers roll up a summary tint" feature was invisible.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const appJs = read('src/app.js');
const css = read('styles/main.css');
const html = read('index.html');

test('container rows use a node-container-<status> class the CSS defines', () => {
  // app.js must generate `node-container-${node.childStatus}`.
  assert.match(appJs, /node-container-\$\{node\.childStatus\}/,
    'app.js should emit node-container-<childStatus> so the tint CSS applies');
  // and the CSS must define a rule for each possible rolled-up status.
  for (const status of ['added', 'removed', 'changed', 'unchanged']) {
    assert.match(css, new RegExp(`\\.node-container-${status}\\b`),
      `styles/main.css missing .node-container-${status}`);
  }
});

test('every element id app.js looks up exists in index.html', () => {
  const ids = new Set();
  for (const m of appJs.matchAll(/\$\(\s*'([-a-zA-Z0-9]+)'\s*\)/g)) ids.add(m[1]);
  for (const m of appJs.matchAll(/getElementById\(\s*'([-a-zA-Z0-9]+)'\s*\)/g)) ids.add(m[1]);
  assert.ok(ids.size > 0, 'expected to find some id lookups');
  for (const id of ids) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html missing id="${id}"`);
  }
});

test('dynamically generated status classes all have CSS rules', () => {
  for (const s of ['added', 'removed', 'changed', 'type-changed', 'unchanged']) {
    assert.match(css, new RegExp(`\\.node-${s}\\b`), `missing .node-${s}`);
  }
});
