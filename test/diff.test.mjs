import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  diff, deepEqual, jsonType, isContainer, ABSENT, isAbsent,
  renderPath, rollupStatus, summarize, isIdentical, segmentLabel,
  lcsPairs, planArray, markMoves,
} from '../src/diff.js';

// Helper: find the leaf node for a given rendered path.
function nodeAt(nodes, path) {
  return nodes.find((n) => n.path === path);
}
function leaves(nodes) {
  return nodes.filter((n) => n.status !== 'container');
}

test('jsonType classifies every JSON type', () => {
  assert.equal(jsonType(null), 'null');
  assert.equal(jsonType([]), 'array');
  assert.equal(jsonType({}), 'object');
  assert.equal(jsonType('x'), 'string');
  assert.equal(jsonType(1), 'number');
  assert.equal(jsonType(true), 'boolean');
});

test('jsonType distinguishes array from object', () => {
  assert.notEqual(jsonType([]), jsonType({}));
});

test('isContainer is true only for objects and arrays', () => {
  assert.equal(isContainer({}), true);
  assert.equal(isContainer([]), true);
  assert.equal(isContainer('s'), false);
  assert.equal(isContainer(3), false);
  assert.equal(isContainer(null), false);
});

test('isAbsent detects the ABSENT sentinel', () => {
  assert.equal(isAbsent(ABSENT), true);
  assert.equal(isAbsent(undefined), false);
  assert.equal(isAbsent(null), false);
});

test('deepEqual: identical primitives', () => {
  assert.equal(deepEqual(1, 1), true);
  assert.equal(deepEqual('a', 'a'), true);
  assert.equal(deepEqual(true, true), true);
  assert.equal(deepEqual(null, null), true);
});

test('deepEqual: differing primitives', () => {
  assert.equal(deepEqual(1, 2), false);
  assert.equal(deepEqual('a', 'b'), false);
  assert.equal(deepEqual(true, false), false);
});

test('deepEqual: type differences are unequal', () => {
  assert.equal(deepEqual(1, '1'), false);
  assert.equal(deepEqual(null, 0), false);
  assert.equal(deepEqual([], {}), false);
  assert.equal(deepEqual(0, false), false);
});

test('deepEqual: nested objects regardless of key order', () => {
  assert.equal(deepEqual({ a: 1, b: 2 }, { b: 2, a: 1 }), true);
  assert.equal(deepEqual({ a: { c: 3 } }, { a: { c: 3 } }), true);
  assert.equal(deepEqual({ a: 1 }, { a: 1, b: 2 }), false);
});

test('deepEqual: arrays are order-sensitive and length-sensitive', () => {
  assert.equal(deepEqual([1, 2, 3], [1, 2, 3]), true);
  assert.equal(deepEqual([1, 2, 3], [3, 2, 1]), false);
  assert.equal(deepEqual([1, 2], [1, 2, 3]), false);
});

test('renderPath builds dot + bracket JSONPath', () => {
  assert.equal(renderPath([]), '$');
  assert.equal(renderPath([{ kind: 'key', value: 'a' }]), '$.a');
  assert.equal(renderPath([{ kind: 'key', value: 'a' }, { kind: 'index', value: 2 }]), '$.a[2]');
});

test('renderPath brackets non-identifier keys', () => {
  assert.equal(renderPath([{ kind: 'key', value: 'has space' }]), '$["has space"]');
  assert.equal(renderPath([{ kind: 'key', value: 'a.b' }]), '$["a.b"]');
  assert.equal(renderPath([{ kind: 'key', value: '123' }]), '$["123"]');
});

test('segmentLabel renders keys and indices', () => {
  assert.equal(segmentLabel(null), '$');
  assert.equal(segmentLabel({ kind: 'key', value: 'name' }), 'name');
  assert.equal(segmentLabel({ kind: 'index', value: 4 }), '[4]');
});

test('rollupStatus prioritises changes over adds/removes', () => {
  assert.equal(rollupStatus(['unchanged', 'unchanged']), 'unchanged');
  assert.equal(rollupStatus(['added']), 'added');
  assert.equal(rollupStatus(['removed']), 'removed');
  assert.equal(rollupStatus(['added', 'removed']), 'changed');
  assert.equal(rollupStatus(['changed', 'added']), 'changed');
  assert.equal(rollupStatus(['type-changed']), 'changed');
});

test('diff: identical documents have zero leaf changes', () => {
  const { summary } = diff({ a: 1, b: 2 }, { a: 1, b: 2 });
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
  assert.equal(summary.changed, 0);
  assert.equal(summary['type-changed'], 0);
  assert.equal(isIdentical(summary), true);
});

test('diff: reordered keys are NOT a change (structural)', () => {
  const { summary } = diff({ a: 1, b: 2, c: 3 }, { c: 3, b: 2, a: 1 });
  assert.equal(isIdentical(summary), true);
});

test('diff: added key detected on the right', () => {
  const { nodes, summary } = diff({ a: 1 }, { a: 1, b: 2 });
  assert.equal(summary.added, 1);
  const n = nodeAt(nodes, '$.b');
  assert.equal(n.status, 'added');
  assert.equal(n.right, 2);
  assert.equal(isAbsent(n.left), true);
});

test('diff: removed key detected on the left', () => {
  const { nodes, summary } = diff({ a: 1, b: 2 }, { a: 1 });
  assert.equal(summary.removed, 1);
  const n = nodeAt(nodes, '$.b');
  assert.equal(n.status, 'removed');
  assert.equal(n.left, 2);
  assert.equal(isAbsent(n.right), true);
});

test('diff: value change (same type) is "changed"', () => {
  const { nodes, summary } = diff({ role: 'user' }, { role: 'admin' });
  assert.equal(summary.changed, 1);
  const n = nodeAt(nodes, '$.role');
  assert.equal(n.status, 'changed');
  assert.equal(n.left, 'user');
  assert.equal(n.right, 'admin');
});

test('diff: string vs number is "type-changed"', () => {
  const { nodes, summary } = diff({ workers: '2' }, { workers: 2 });
  assert.equal(summary['type-changed'], 1);
  const n = nodeAt(nodes, '$.workers');
  assert.equal(n.status, 'type-changed');
  assert.equal(n.leftType, 'string');
  assert.equal(n.rightType, 'number');
});

test('diff: object vs array is type-changed', () => {
  const { nodes } = diff({ x: {} }, { x: [] });
  const n = nodeAt(nodes, '$.x');
  assert.equal(n.status, 'type-changed');
  assert.equal(n.leftType, 'object');
  assert.equal(n.rightType, 'array');
});

test('diff: null vs value is type-changed', () => {
  const { nodes } = diff({ x: null }, { x: 5 });
  const n = nodeAt(nodes, '$.x');
  assert.equal(n.status, 'type-changed');
  assert.equal(n.leftType, 'null');
});

test('diff: deeply nested change carries full path', () => {
  const { nodes, summary } = diff(
    { profile: { address: { city: 'London' } } },
    { profile: { address: { city: 'Paris' } } },
  );
  assert.equal(summary.changed, 1);
  const n = nodeAt(nodes, '$.profile.address.city');
  assert.ok(n, 'expected deep path node');
  assert.equal(n.status, 'changed');
  assert.equal(n.depth, 3);
});

test('diff: arrays diff positionally by index', () => {
  const { nodes, summary } = diff(
    { items: [{ qty: 1 }, { qty: 5 }, { qty: 2 }] },
    { items: [{ qty: 3 }, { qty: 5 }] },
  );
  assert.equal(nodeAt(nodes, '$.items[0].qty').status, 'changed');
  assert.equal(nodeAt(nodes, '$.items[1].qty').status, 'unchanged');
  // third item removed entirely
  const removed = nodeAt(nodes, '$.items[2]');
  assert.equal(removed.status, 'removed');
  assert.equal(summary.removed >= 1, true);
});

test('diff: longer array on right yields added elements', () => {
  const { nodes } = diff({ a: [1] }, { a: [1, 2, 3] });
  assert.equal(nodeAt(nodes, '$.a[1]').status, 'added');
  assert.equal(nodeAt(nodes, '$.a[2]').status, 'added');
});

test('diff: nodes are pre-order (parent before children)', () => {
  const { nodes } = diff({ a: { b: 1 } }, { a: { b: 2 } });
  const parentIdx = nodes.findIndex((n) => n.path === '$.a');
  const childIdx = nodes.findIndex((n) => n.path === '$.a.b');
  assert.ok(parentIdx >= 0 && childIdx > parentIdx, 'parent must precede child');
});

test('diff: container node summarises subtree via childStatus', () => {
  const { nodes } = diff({ a: { b: 1 } }, { a: { b: 2 } });
  const container = nodeAt(nodes, '$.a');
  assert.equal(container.status, 'container');
  assert.equal(container.childStatus, 'changed');
});

test('diff: unchanged nested container rolls up to unchanged', () => {
  const { nodes } = diff({ a: { b: 1 }, c: 9 }, { a: { b: 1 }, c: 8 });
  const container = nodeAt(nodes, '$.a');
  assert.equal(container.childStatus, 'unchanged');
});

test('diff: root scalar change is captured', () => {
  const { nodes, summary } = diff('hello', 'world');
  assert.equal(summary.changed, 1);
  assert.equal(nodes[0].path, '$');
  assert.equal(nodes[0].status, 'changed');
});

test('diff: root type change (array to object)', () => {
  const { nodes } = diff([1, 2], { a: 1 });
  assert.equal(nodes[0].status, 'type-changed');
});

test('diff: mixed add/remove/change/type in one document', () => {
  const { summary } = diff(
    { keep: 1, drop: 2, change: 'a', retype: '5' },
    { keep: 1, change: 'b', retype: 5, add: true },
  );
  assert.equal(summary.added, 1);   // add
  assert.equal(summary.removed, 1); // drop
  assert.equal(summary.changed, 1); // change
  assert.equal(summary['type-changed'], 1); // retype
});

test('diff: numeric zero vs boolean false is type-changed not equal', () => {
  const { nodes } = diff({ x: 0 }, { x: false });
  assert.equal(nodeAt(nodes, '$.x').status, 'type-changed');
});

test('diff: empty objects are identical', () => {
  const { summary } = diff({}, {});
  assert.equal(isIdentical(summary), true);
});

test('diff: empty vs populated object yields all-added', () => {
  const { summary } = diff({}, { a: 1, b: 2 });
  assert.equal(summary.added, 2);
});

test('summarize counts containers separately', () => {
  const { nodes, summary } = diff({ a: { b: 1 } }, { a: { b: 2 } });
  assert.ok(summary.containers >= 1);
  // containers are not counted in total leaf tally
  assert.equal(summary.total, leaves(nodes).length);
});

test('isIdentical true only when no destructive change exists', () => {
  assert.equal(isIdentical({ added: 0, removed: 0, changed: 0, 'type-changed': 0 }), true);
  assert.equal(isIdentical({ added: 1, removed: 0, changed: 0, 'type-changed': 0 }), false);
  assert.equal(isIdentical({ added: 0, removed: 0, changed: 0, 'type-changed': 1 }), false);
});

test('diff: keys with special characters get bracketed paths', () => {
  const { nodes } = diff({ 'a.b': 1 }, { 'a.b': 2 });
  const n = nodeAt(nodes, '$["a.b"]');
  assert.ok(n);
  assert.equal(n.status, 'changed');
});

test('diff: unchanged leaf recorded with both sides equal', () => {
  const { nodes } = diff({ a: 7 }, { a: 7 });
  const n = nodeAt(nodes, '$.a');
  assert.equal(n.status, 'unchanged');
  assert.equal(n.left, n.right);
});

// ── Smart array diffing (LCS + keyed matching + genuine-move detection) ───────
// These are the v1.1 headline: index-pairing turned a single front insert into a
// cascade of false changes/moves. The engine must now match by identity so an
// insert/delete/reorder reads as the minimal add/remove/moved set.

function statusesUnder(nodes, prefix) {
  return nodes
    .filter((n) => n.status !== 'container' && n.path.startsWith(prefix))
    .map((n) => `${n.path}:${n.status}`);
}

test('lcsPairs: finds the longest common subsequence by deep equality', () => {
  assert.deepEqual(lcsPairs([1, 2, 3], [2, 3]), [[1, 0], [2, 1]]);
  assert.deepEqual(lcsPairs(['a', 'b', 'c'], ['a', 'c']), [[0, 0], [2, 1]]);
  assert.deepEqual(lcsPairs([], [1, 2]), []);
});

test('lcsPairs: matches structural values, not references', () => {
  const pairs = lcsPairs([{ x: 1 }, { x: 2 }], [{ x: 2 }]);
  assert.deepEqual(pairs, [[1, 0]]);
});

test('array front-insert is ONE added, not a shifted cascade', () => {
  const { nodes, summary } = diff({ l: ['b', 'c'] }, { l: ['a', 'b', 'c'] });
  assert.equal(summary.added, 1);
  assert.equal(summary.changed, 0);
  assert.equal(summary.moved, 0);      // b and c shifted only incidentally
  assert.equal(summary.unchanged, 2);
  assert.equal(nodeAt(nodes, '$.l[0]').status, 'added');
});

test('array front-delete is ONE removed, not a cascade', () => {
  const { summary } = diff({ l: ['a', 'b', 'c'] }, { l: ['b', 'c'] });
  assert.equal(summary.removed, 1);
  assert.equal(summary.changed, 0);
  assert.equal(summary.moved, 0);
  assert.equal(summary.unchanged, 2);
});

test('array append yields added elements only', () => {
  const { nodes, summary } = diff({ a: [1] }, { a: [1, 2, 3] });
  assert.equal(summary.added, 2);
  assert.equal(summary.unchanged, 1);
  assert.equal(nodeAt(nodes, '$.a[1]').status, 'added');
  assert.equal(nodeAt(nodes, '$.a[2]').status, 'added');
});

test('array elements matched by id-like key across a reorder', () => {
  const left = { list: [{ id: 1, v: 'x' }, { id: 2, v: 'y' }, { id: 3, v: 'z' }] };
  const right = { list: [{ id: 3, v: 'z' }, { id: 1, v: 'x' }, { id: 2, v: 'y' }] };
  const { summary } = diff(left, right);
  // A pure rotation of 3 keyed objects is expressible as ONE move.
  assert.equal(summary.moved, 1);
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
  assert.equal(summary.changed, 0);
});

test('keyed matching: a reorder + one edit reads as changed, not a cascade', () => {
  const left = { items: [{ sku: 'A1', qty: 1 }, { sku: 'B2', qty: 5 }] };
  const right = { items: [{ sku: 'B2', qty: 5 }, { sku: 'A1', qty: 9 }] };
  const { nodes, summary } = diff(left, right);
  assert.equal(summary.changed, 1);   // A1.qty 1 -> 9
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
  // The edited element is found by its key, wherever it moved to.
  const changed = nodes.find((n) => n.status === 'changed');
  assert.ok(changed.path.endsWith('.qty'));
});

test('keyed matching: added and removed keyed elements detected', () => {
  const left = { u: [{ id: 1 }, { id: 2 }] };
  const right = { u: [{ id: 2 }, { id: 3 }] };
  const { summary } = diff(left, right);
  assert.equal(summary.added, 1);    // id 3
  assert.equal(summary.removed, 1);  // id 1
});

test('keyed matching only fires when the key is unique on both sides', () => {
  // Duplicate ids make the key unsafe -> falls back to LCS (positional-ish).
  const left = { u: [{ id: 1, v: 'a' }, { id: 1, v: 'b' }] };
  const right = { u: [{ id: 1, v: 'a' }, { id: 1, v: 'c' }] };
  const plan = planArray(left.u, right.u);
  assert.equal(plan.strategy, 'lcs');
});

test('planArray picks a keyed strategy for uniformly-keyed objects', () => {
  const plan = planArray([{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 1 }]);
  assert.equal(plan.strategy, 'key');
  assert.equal(plan.key, 'id');
});

test('genuine move in a scalar array is reported once, not as remove+add', () => {
  // [1,2,3] -> [2,3,1]: the 1 jumped to the end.
  const { nodes, summary } = diff([1, 2, 3], [2, 3, 1]);
  assert.equal(summary.moved, 1);
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
  const moved = nodes.find((n) => n.status === 'moved');
  assert.equal(moved.fromIndex, 0);
  assert.equal(moved.toIndex, 2);
});

test('a single transposition [a,b] -> [b,a] is one move', () => {
  const { summary } = diff(['a', 'b'], ['b', 'a']);
  assert.equal(summary.moved, 1);
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
});

test('markMoves: elements displaced only by an insertion are NOT moves', () => {
  // left indices [0,1] survive in order after prepending a new element.
  const moves = markMoves([{ li: null, ri: 0 }, { li: 0, ri: 1 }, { li: 1, ri: 2 }]);
  assert.equal(moves.size, 0);
});

test('markMoves: an element that jumps out of order IS a move', () => {
  // matched pairs (by ri order) have left indices [1,2,0] -> LIS is [1,2], so 0 moved.
  const moves = markMoves([{ li: 1, ri: 0 }, { li: 2, ri: 1 }, { li: 0, ri: 2 }]);
  assert.equal(moves.size, 1);
  assert.ok(moves.has(2)); // the ri of the out-of-order pair
});

test('a tail scalar edit is a change, not remove+add', () => {
  const { nodes, summary } = diff([1, 2, 3], [1, 2, 9]);
  assert.equal(summary.changed, 1);
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
  assert.equal(nodeAt(nodes, '$[2]').status, 'changed');
});

test('moved nodes carry fromIndex/toIndex and a moved rollup does not read identical', () => {
  const { summary } = diff([1, 2, 3], [3, 1, 2]);
  assert.ok(summary.moved >= 1);
  assert.equal(isIdentical(summary), false); // order changed => not identical
});

test('the array-insert showcase example produces exactly one added row', () => {
  // Mirrors data/examples.js "Array: front insert" — its hint promises this.
  const left = { log: ['boot', 'connect', 'ready'] };
  const right = { log: ['init', 'boot', 'connect', 'ready'] };
  const { nodes, summary } = diff(left, right);
  const changes = statusesUnder(nodes, '$.log').filter((s) => !s.endsWith(':unchanged'));
  assert.deepEqual(changes, ['$.log[0]:added']);
  assert.equal(summary.moved, 0);
});

test('a middle scalar edit is a single change (fusion is not tail-only)', () => {
  const { nodes, summary } = diff([1, 2, 3], [1, 9, 3]);
  assert.equal(summary.changed, 1);
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
  assert.equal(nodeAt(nodes, '$[1]').status, 'changed');
});

test('edit-plus-append: one changed and one added, no phantom remove', () => {
  const { summary } = diff([1, 2], [1, 9, 5]);
  assert.equal(summary.changed, 1); // 2 -> 9
  assert.equal(summary.added, 1);   // 5
  assert.equal(summary.removed, 0);
});

test('unkeyed object array reorder is detected as a move', () => {
  const { summary } = diff([{ a: 1 }, { a: 2 }], [{ a: 2 }, { a: 1 }]);
  assert.equal(summary.moved, 1);
  assert.equal(summary.changed, 0);
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
});

test('keyed matching tolerates a mixed reorder + add + remove without cascade', () => {
  const left = { rows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
  const right = { rows: [{ id: 'c' }, { id: 'd' }, { id: 'a' }] };
  const { summary } = diff(left, right);
  assert.equal(summary.added, 1);    // d
  assert.equal(summary.removed, 1);  // b
  assert.equal(summary.changed, 0);
  // a and c are preserved; at most one of them is a genuine reorder.
  assert.ok(summary.moved <= 2);
});
