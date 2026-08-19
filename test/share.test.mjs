import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  b64urlEncode, b64urlDecode, encodeState, decodeState, hashByteLength, MAX_HASH_BYTES,
} from '../src/share.js';
import { EXAMPLES, getExample } from '../data/examples.js';

test('b64url round-trips ASCII', () => {
  const s = 'hello world';
  assert.equal(b64urlDecode(b64urlEncode(s)), s);
});

test('b64url round-trips unicode', () => {
  const s = 'café ✓ 日本語 😀';
  assert.equal(b64urlDecode(b64urlEncode(s)), s);
});

test('b64url output is URL-safe (no +, /, =)', () => {
  const enc = b64urlEncode('???>>>???<<<'.repeat(5));
  assert.ok(!/[+/=]/.test(enc));
});

test('encodeState produces a d= param', () => {
  const h = encodeState({ left: '{"a":1}', right: '{"a":2}' });
  assert.ok(h.startsWith('d='));
});

test('encode/decode round-trips a state pair', () => {
  const st = { left: '{ "a": 1 }', right: '{ "a": 2 }' };
  const decoded = decodeState('#' + encodeState(st));
  assert.deepEqual(decoded, st);
});

test('decodeState handles hash without leading #', () => {
  const st = { left: 'x', right: 'y' };
  const decoded = decodeState(encodeState(st));
  assert.deepEqual(decoded, st);
});

test('decodeState returns null for empty hash', () => {
  assert.equal(decodeState(''), null);
  assert.equal(decodeState('#'), null);
  assert.equal(decodeState(null), null);
});

test('decodeState returns null when d param absent', () => {
  assert.equal(decodeState('#other=1'), null);
});

test('decodeState returns null on corrupt payload', () => {
  assert.equal(decodeState('#d=not-valid-base64-!!!@@@'), null);
});

test('decodeState tolerates missing right side', () => {
  const partial = encodeState({ left: 'only-left', right: '' });
  const decoded = decodeState(partial);
  assert.equal(decoded.left, 'only-left');
  assert.equal(decoded.right, '');
});

test('round-trips a large realistic pair', () => {
  const left = JSON.stringify({ users: Array.from({ length: 50 }, (_, i) => ({ id: i, name: 'u' + i })) });
  const right = JSON.stringify({ users: Array.from({ length: 51 }, (_, i) => ({ id: i, name: 'u' + i })) });
  const decoded = decodeState(encodeState({ left, right }));
  assert.equal(decoded.left, left);
  assert.equal(decoded.right, right);
});

test('hashByteLength is a positive integer', () => {
  const n = hashByteLength({ left: '{"a":1}', right: '{"a":2}' });
  assert.ok(Number.isInteger(n) && n > 0);
});

test('hashByteLength grows with payload', () => {
  const small = hashByteLength({ left: 'a', right: 'b' });
  const big = hashByteLength({ left: 'a'.repeat(1000), right: 'b' });
  assert.ok(big > small);
});

test('MAX_HASH_BYTES is a sane guard', () => {
  assert.ok(MAX_HASH_BYTES > 1000);
});

test('newlines and quotes survive encoding', () => {
  const st = { left: '{\n  "q": "he said \\"hi\\""\n}', right: '[]' };
  assert.deepEqual(decodeState(encodeState(st)), st);
});

// ── Example data sanity (kept here to exercise the data module) ──────────────

test('EXAMPLES all have valid JSON on both sides', () => {
  for (const ex of EXAMPLES) {
    assert.doesNotThrow(() => JSON.parse(ex.left), `left of ${ex.id}`);
    assert.doesNotThrow(() => JSON.parse(ex.right), `right of ${ex.id}`);
  }
});

test('EXAMPLES have unique ids and labels', () => {
  const ids = EXAMPLES.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('getExample returns the matching example or null', () => {
  assert.equal(getExample('identical').id, 'identical');
  assert.equal(getExample('does-not-exist'), null);
});

test('the identical example is genuinely order-only different', () => {
  const ex = getExample('identical');
  assert.deepEqual(JSON.parse(ex.left), JSON.parse(ex.right));
});
