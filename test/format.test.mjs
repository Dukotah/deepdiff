import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  preview, pretty, truncate, statusMeta, summaryLine,
} from '../src/format.js';
import { ABSENT } from '../src/diff.js';

test('preview: quotes strings', () => {
  assert.equal(preview('hello'), '"hello"');
});

test('preview: numbers and booleans as-is', () => {
  assert.equal(preview(42), '42');
  assert.equal(preview(true), 'true');
});

test('preview: null literal', () => {
  assert.equal(preview(null), 'null');
});

test('preview: array shows item count', () => {
  assert.equal(preview([1, 2, 3]), '[ 3 items ]');
  assert.equal(preview([1]), '[ 1 item ]');
});

test('preview: object shows key count', () => {
  assert.equal(preview({ a: 1, b: 2 }), '{ 2 keys }');
  assert.equal(preview({ a: 1 }), '{ 1 key }');
});

test('preview: ABSENT renders as empty-set glyph', () => {
  assert.equal(preview(ABSENT), '∅');
});

test('preview: truncates long strings', () => {
  const long = 'x'.repeat(200);
  const out = preview(long, 20);
  assert.ok(out.length <= 20);
  assert.ok(out.endsWith('…'));
});

test('pretty: pretty-prints objects', () => {
  const out = pretty({ a: 1 });
  assert.ok(out.includes('\n'));
  assert.ok(out.includes('"a": 1'));
});

test('pretty: ABSENT is empty string', () => {
  assert.equal(pretty(ABSENT), '');
});

test('truncate: short strings unchanged', () => {
  assert.equal(truncate('abc', 10), 'abc');
});

test('truncate: adds ellipsis when over limit', () => {
  assert.equal(truncate('abcdef', 4), 'abc…');
});

test('truncate: coerces non-strings', () => {
  assert.equal(truncate(12345, 3), '12…');
});

test('statusMeta: returns label and css class', () => {
  assert.equal(statusMeta('added').cls, 'added');
  assert.equal(statusMeta('added').sign, '+');
  assert.equal(statusMeta('removed').sign, '−');
  assert.equal(statusMeta('type-changed').label, 'type changed');
});

test('statusMeta: unknown status falls back to unchanged', () => {
  assert.equal(statusMeta('nope').cls, 'unchanged');
});

test('summaryLine: no differences message', () => {
  const s = { added: 0, removed: 0, changed: 0, 'type-changed': 0 };
  assert.match(summaryLine(s), /identical/i);
});

test('summaryLine: single category', () => {
  const s = { added: 3, removed: 0, changed: 0, 'type-changed': 0 };
  assert.equal(summaryLine(s), '3 added');
});

test('summaryLine: multiple categories joined', () => {
  const s = { added: 1, removed: 2, changed: 3, 'type-changed': 0 };
  assert.equal(summaryLine(s), '1 added · 2 removed · 3 changed');
});

test('summaryLine: includes type-changed', () => {
  const s = { added: 0, removed: 0, changed: 0, 'type-changed': 4 };
  assert.match(summaryLine(s), /4 type changed/);
});
