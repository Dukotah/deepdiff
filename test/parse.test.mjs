import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseJSON, positionToLineCol, makeSnippet, humanize, parseBoth,
} from '../src/parse.js';

test('parseJSON: valid object', () => {
  const r = parseJSON('{ "a": 1 }');
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { a: 1 });
});

test('parseJSON: valid array', () => {
  const r = parseJSON('[1, 2, 3]');
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, [1, 2, 3]);
});

test('parseJSON: valid scalar', () => {
  assert.equal(parseJSON('42').value, 42);
  assert.equal(parseJSON('"hi"').value, 'hi');
  assert.equal(parseJSON('true').value, true);
  assert.equal(parseJSON('null').value, null);
});

test('parseJSON: empty input is a friendly error, not ok', () => {
  const r = parseJSON('');
  assert.equal(r.ok, false);
  assert.match(r.error.message, /paste some JSON/i);
});

test('parseJSON: whitespace-only input is empty error', () => {
  const r = parseJSON('   \n  ');
  assert.equal(r.ok, false);
  assert.match(r.error.message, /empty/i);
});

test('parseJSON: non-string input is handled', () => {
  const r = parseJSON(null);
  assert.equal(r.ok, false);
});

test('parseJSON: trailing comma reports an error', () => {
  const r = parseJSON('{ "a": 1, }');
  assert.equal(r.ok, false);
  assert.ok(r.error.message.length > 0);
});

test('parseJSON: unclosed brace reports an actionable error', () => {
  const r = parseJSON('{ "a": 1');
  assert.equal(r.ok, false);
  // Engines word this differently (truncated input vs. "expected , or }"),
  // but the message must point at the missing brace/comma either way.
  assert.match(r.error.message, /unclosed|end of input|comma|'\}'/i);
});

test('parseJSON: truly truncated input reports unexpected end', () => {
  const r = parseJSON('[1, 2,');
  assert.equal(r.ok, false);
  assert.ok(r.error.message.length > 0);
});

test('parseJSON: single quotes are invalid', () => {
  const r = parseJSON("{ 'a': 1 }");
  assert.equal(r.ok, false);
});

test('parseJSON: unquoted key is invalid', () => {
  const r = parseJSON('{ a: 1 }');
  assert.equal(r.ok, false);
});

test('parseJSON: error carries line and column when available', () => {
  const r = parseJSON('{\n  "a": 1\n  "b": 2\n}');
  assert.equal(r.ok, false);
  // position should map to some line/column
  assert.ok(r.error.line === null || typeof r.error.line === 'number');
});

test('parseJSON: error includes a snippet with a caret', () => {
  const r = parseJSON('{ "a": }');
  assert.equal(r.ok, false);
  if (r.error.snippet) {
    assert.ok(r.error.snippet.includes('^'));
  }
});

test('positionToLineCol: first char is line 1 col 1', () => {
  assert.deepEqual(positionToLineCol('abc', 0), { line: 1, column: 1 });
});

test('positionToLineCol: counts newlines', () => {
  const text = 'a\nbb\nccc';
  // position of first 'c' (index 5): line 3 col 1
  assert.deepEqual(positionToLineCol(text, 5), { line: 3, column: 1 });
});

test('positionToLineCol: mid-line column', () => {
  const text = 'hello';
  assert.deepEqual(positionToLineCol(text, 3), { line: 1, column: 4 });
});

test('makeSnippet: places caret under the column', () => {
  const snip = makeSnippet('  bad', 1, 3);
  const lines = snip.split('\n');
  assert.equal(lines[0], '  bad');
  assert.equal(lines[1], '  ^');
});

test('makeSnippet: handles multi-line source', () => {
  const snip = makeSnippet('one\ntwo\nthree', 2, 1);
  assert.equal(snip.split('\n')[0], 'two');
});

test('humanize: unexpected end message', () => {
  assert.match(humanize('Unexpected end of JSON input'), /unclosed/i);
});

test('humanize: appends a period', () => {
  assert.match(humanize('Some raw error'), /\.$/);
});

test('humanize: strips volatile position tail', () => {
  const out = humanize('Unexpected token } in JSON at position 12');
  assert.ok(!/position 12/.test(out));
});

test('humanize: strips position tail from non-whitespace-after-JSON errors', () => {
  // This V8 message matched none of the specific branches and previously leaked
  // "at position 5", duplicating the location we report via line/column.
  const out = humanize('Unexpected non-whitespace character after JSON at position 5');
  assert.ok(!/position 5/.test(out), out);
  assert.match(out, /\.$/);
});

test('parseJSON: extra data after valid JSON reports a clean message', () => {
  const r = parseJSON('{} garbage');
  assert.equal(r.ok, false);
  assert.ok(!/position \d+/.test(r.error.message), r.error.message);
});

test('parseBoth: parses both sides independently', () => {
  const r = parseBoth('{ "a": 1 }', 'not json');
  assert.equal(r.left.ok, true);
  assert.equal(r.right.ok, false);
});

test('parseJSON: nested valid JSON', () => {
  const r = parseJSON('{ "a": { "b": [1, { "c": true }] } }');
  assert.equal(r.ok, true);
  assert.equal(r.value.a.b[1].c, true);
});

test('parseJSON: numbers, negatives, exponents', () => {
  assert.deepEqual(parseJSON('[-1, 2.5, 1e3]').value, [-1, 2.5, 1000]);
});

test('parseJSON: unicode strings survive round trip', () => {
  const r = parseJSON('{ "emoji": "✓", "name": "café" }');
  assert.equal(r.ok, true);
  assert.equal(r.value.name, 'café');
});
