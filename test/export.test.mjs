import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diff } from '../src/diff.js';
import { diffToText, diffToMarkdown, summaryText, lineFor } from '../src/export.js';

// export.js turns a computed diff into copyable text so the result can leave the
// tab into a PR, an issue, or Slack. These tests pin the exact serialized shapes.

test('lineFor renders each status with its glyph', () => {
  assert.equal(
    lineFor({ status: 'added', path: '$.a', right: 1 }),
    '+ $.a: 1',
  );
  assert.equal(
    lineFor({ status: 'removed', path: '$.a', left: 'x' }),
    '- $.a: "x"',
  );
  assert.equal(
    lineFor({ status: 'changed', path: '$.a', left: 1, right: 2 }),
    '~ $.a: 1 -> 2',
  );
  assert.equal(
    lineFor({ status: 'type-changed', path: '$.a', left: '5', right: 5, leftType: 'string', rightType: 'number' }),
    '≠ $.a: "5" -> 5   (string -> number)',
  );
  assert.equal(
    lineFor({ status: 'moved', path: '$[2]', fromIndex: 0, toIndex: 2 }),
    '⇄ $[2]   (moved from index 0 to 2)',
  );
});

test('lineFor returns null for non-change rows', () => {
  assert.equal(lineFor({ status: 'unchanged', path: '$.a' }), null);
  assert.equal(lineFor({ status: 'container', path: '$.a' }), null);
});

test('lineFor labels the root path readably', () => {
  const line = lineFor({ status: 'changed', path: '$', left: 'a', right: 'b' });
  assert.ok(line.includes('$ (root)'));
});

test('diffToText lists every change, one per line, in tree order', () => {
  const { nodes } = diff(
    { keep: 1, drop: 2, role: 'user' },
    { keep: 1, role: 'admin', added: true },
  );
  const text = diffToText(nodes);
  const lines = text.split('\n');
  assert.ok(lines.some((l) => l.startsWith('~ $.role:')));
  assert.ok(lines.some((l) => l.startsWith('- $.drop:')));
  assert.ok(lines.some((l) => l.startsWith('+ $.added:')));
  // No unchanged/container noise leaks in.
  assert.ok(lines.every((l) => /^[+\-~≠⇄] /.test(l)));
});

test('diffToText reports identical documents cleanly', () => {
  const { nodes } = diff({ a: 1 }, { a: 1 });
  assert.match(diffToText(nodes), /No differences/);
});

test('diffToText includes a moved line for a reorder', () => {
  const { nodes } = diff([1, 2, 3], [2, 3, 1]);
  const text = diffToText(nodes);
  assert.match(text, /⇄ .*moved from index 0 to 2/);
});

test('summaryText joins non-zero counts', () => {
  assert.equal(
    summaryText({ added: 2, removed: 1, changed: 3, 'type-changed': 0, moved: 0 }),
    '2 added, 1 removed, 3 changed',
  );
  assert.equal(summaryText({ added: 0, removed: 0, changed: 0 }), 'No differences.');
  assert.equal(
    summaryText({ added: 0, removed: 0, changed: 0, 'type-changed': 1, moved: 2 }),
    '1 type-changed, 2 moved',
  );
});

test('diffToMarkdown wraps the diff in a fenced ```diff block with a summary head', () => {
  const { nodes, summary } = diff({ a: 1 }, { a: 2 });
  const md = diffToMarkdown(nodes, summary);
  assert.ok(md.startsWith('**DeepDiff:** 1 changed'));
  assert.ok(md.includes('```diff'));
  assert.ok(md.trimEnd().endsWith('```'));
  assert.ok(md.includes('~ $.a: 1 -> 2'));
});

test('diffToMarkdown of identical docs still produces a valid block', () => {
  const { nodes, summary } = diff({ a: 1 }, { a: 1 });
  const md = diffToMarkdown(nodes, summary);
  assert.ok(md.includes('```diff'));
  assert.match(md, /No differences/);
});

test('export truncates very long values so a line stays pasteable', () => {
  const big = 'z'.repeat(500);
  const { nodes } = diff({ a: 'x' }, { a: big });
  const line = diffToText(nodes);
  assert.ok(line.length < 300, 'long values are truncated in the export line');
});
