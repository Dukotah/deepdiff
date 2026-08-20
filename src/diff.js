// diff.js — the pure deep-diff engine. Zero browser globals; imports & runs under node.
//
// Given two already-parsed JSON values, produce a flat, ordered list of nodes.
// Each node describes one path in the merged tree and carries a `status`:
//   'added'        — present only on the right (new)
//   'removed'      — present only on the left (old)
//   'changed'      — present on both, same type, different scalar value
//   'type-changed' — present on both, different JSON type
//   'unchanged'    — present on both, deeply equal
//   'moved'        — same value, different array position (fromIndex → toIndex)
//   'container'    — an object/array node whose children carry the real changes
//
// Nodes also carry a JSON-path breadcrumb (segments + a rendered path string),
// a depth, and (for leaves) the left/right values. Containers get a rolled-up
// `childStatus` summarising the most significant change beneath them, so the UI
// can collapse/tint whole subtrees.

// ── JSON type classification ─────────────────────────────────────────────────

export function jsonType(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v; // 'object' | 'string' | 'number' | 'boolean' | 'undefined'
}

const CONTAINER_TYPES = new Set(['object', 'array']);

export function isContainer(v) {
  return CONTAINER_TYPES.has(jsonType(v));
}

// A sentinel used to mark "this key does not exist on this side". Using a unique
// symbol avoids colliding with a legitimate `undefined` value inside the data.
export const ABSENT = Symbol('absent');

export function isAbsent(v) {
  return v === ABSENT;
}

// ── Deep structural equality (JSON semantics) ────────────────────────────────

export function deepEqual(a, b) {
  const ta = jsonType(a);
  const tb = jsonType(b);
  if (ta !== tb) return false;
  if (ta === 'array') {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (ta === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  // scalars: number, string, boolean, null. NaN !== NaN by JSON rules, but
  // JSON.parse never yields NaN so Object.is-style handling is unnecessary here.
  return a === b;
}

// ── Path rendering ───────────────────────────────────────────────────────────

// Render a list of segments into a JSONPath-ish breadcrumb string.
// Object keys that are safe identifiers use dot notation (a.b.c); anything else
// (array indices, keys with spaces/dots/quotes) uses bracket notation.
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function renderPath(segments) {
  let out = '$';
  for (const seg of segments) {
    if (seg.kind === 'index') {
      out += `[${seg.value}]`;
    } else if (IDENT.test(seg.value)) {
      out += `.${seg.value}`;
    } else {
      out += `[${JSON.stringify(seg.value)}]`;
    }
  }
  return out;
}

// The display "label" for a node — the last segment, in a friendly form.
export function segmentLabel(seg) {
  if (!seg) return '$';
  return seg.kind === 'index' ? `[${seg.value}]` : seg.value;
}

// ── Status precedence (for rolling up container change summaries) ────────────

const STATUS_RANK = {
  unchanged: 0,
  moved: 1,
  added: 1,
  removed: 1,
  changed: 2,
  'type-changed': 2,
};

// Given a set of child statuses, return the single most-significant one, or
// 'unchanged' if everything below is unchanged. Mixed add/remove/change rolls
// up to a generic 'changed' so containers read as "something inside moved".
export function rollupStatus(statuses) {
  let seenChange = false;
  let seenAdd = false;
  let seenRemove = false;
  let seenMoved = false;
  for (const s of statuses) {
    if (s === 'changed' || s === 'type-changed') seenChange = true;
    else if (s === 'added') seenAdd = true;
    else if (s === 'removed') seenRemove = true;
    else if (s === 'container-changed') seenChange = true;
    else if (s === 'moved') seenMoved = true;
  }
  if (seenChange) return 'changed';
  if (seenAdd && seenRemove) return 'changed';
  if (seenAdd) return 'added';
  if (seenRemove) return 'removed';
  if (seenMoved) return 'changed';
  return 'unchanged';
}

// ── Smart array matching ─────────────────────────────────────────────────────
//
// Naive index-pairing turns a single front insert/delete into a cascade of false
// "changed" rows — exactly the line-diff behaviour this tool promises to beat.
// Instead we match array elements by identity:
//
//   1. If the elements are objects that all carry a stable id-like key
//      (id/_id/uuid/key/name/sku), pair them by that key. This is jsondiffpatch's
//      `objectHash` strategy.
//   2. Otherwise run a longest-common-subsequence over the elements (compared by
//      deep equality). Elements on the common subsequence are unchanged/moved;
//      the rest are add/remove, and a leftover remove+add at the same output slot
//      is reported as a single `changed` pair.
//
// The result is an ordered list of "ops", each `{ li, ri }` where `li`/`ri` are
// the original left/right indices (or null for a pure add/remove). Paths are
// rendered against the RIGHT index when present (the "new" document the reader is
// migrating toward), falling back to the left index for pure removals, so paths
// stay honest.

const ID_KEYS = ['id', '_id', 'uuid', 'key', 'name', 'sku'];

// Pick the first id-like key that is present-and-scalar on EVERY element of both
// arrays and unique within each array. Returns the key name or null.
function pickArrayKey(left, right) {
  const all = left.concat(right);
  if (all.length === 0) return null;
  for (const el of all) {
    if (jsonType(el) !== 'object') return null;
  }
  for (const key of ID_KEYS) {
    if (isUsableKey(left, key) && isUsableKey(right, key)) return key;
  }
  return null;
}

function isUsableKey(arr, key) {
  const seen = new Set();
  for (const el of arr) {
    if (!Object.prototype.hasOwnProperty.call(el, key)) return false;
    const v = el[key];
    const t = jsonType(v);
    if (t !== 'string' && t !== 'number' && t !== 'boolean') return false;
    const tag = t + ':' + String(v);
    if (seen.has(tag)) return false; // not unique — unsafe to key on
    seen.add(tag);
  }
  return true;
}

// Keyed matching: pair elements sharing the same id value. Output order follows
// the right array (new document), with left-only removals appended in left order.
function matchByKey(left, right, key) {
  const leftByKey = new Map();
  left.forEach((el, li) => leftByKey.set(keyTag(el[key]), li));

  const ops = [];
  const usedLeft = new Set();
  right.forEach((el, ri) => {
    const tag = keyTag(el[key]);
    if (leftByKey.has(tag)) {
      const li = leftByKey.get(tag);
      usedLeft.add(li);
      ops.push({ li, ri });
    } else {
      ops.push({ li: null, ri }); // added
    }
  });
  left.forEach((el, li) => {
    if (!usedLeft.has(li)) ops.push({ li, ri: null }); // removed
  });
  return ops;
}

function keyTag(v) {
  return jsonType(v) + ':' + String(v);
}

// LCS over two arrays compared by deep equality. Returns the list of matched
// index pairs [ [li, ri], ... ] in increasing order — the longest common
// subsequence.
export function lcsPairs(left, right) {
  const n = left.length;
  const m = right.length;
  // dp[i][j] = LCS length of left[i:] and right[j:]
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (deepEqual(left[i], right[j])) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (deepEqual(left[i], right[j])) { pairs.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

// LCS-based matching. Elements on the common subsequence are matched pairs; the
// gaps between them become removals (left-only) then additions (right-only).
//
// Two refinements keep the result quiet:
//   • A removed value that reappears verbatim as an added value elsewhere is a
//     genuine relocation — pair the two into one op so it can be reported as a
//     single `moved` rather than a remove + an unrelated add.
//   • A leftover remove aligned with a leftover add in the SAME gap is fused into
//     one `changed` pair so a single edited element reads as one change.
function matchByLcs(left, right) {
  const common = lcsPairs(left, right);
  const commonLeft = new Set(common.map(([l]) => l));
  const commonRight = new Set(common.map(([, r]) => r));

  // Collect the non-common left (removed) and right (added) indices.
  const removes = [];
  const adds = [];
  for (let i = 0; i < left.length; i++) if (!commonLeft.has(i)) removes.push(i);
  for (let j = 0; j < right.length; j++) if (!commonRight.has(j)) adds.push(j);

  // Relocation pass: match a removed value to an equal added value (each used
  // once). These become matched pairs so `walk` can tag them `moved`.
  const relocated = new Map(); // li -> ri
  const relocatedRi = new Set();
  const takenAdd = new Set();
  for (const li of removes) {
    for (const ri of adds) {
      if (takenAdd.has(ri)) continue;
      if (deepEqual(left[li], right[ri])) { relocated.set(li, ri); relocatedRi.add(ri); takenAdd.add(ri); break; }
    }
  }

  // Emit ops in right-document order, then trailing pure removes.
  const ops = [];
  const pendingRemoves = removes.filter((li) => !relocated.has(li));

  for (let j = 0; j < right.length; j++) {
    if (commonRight.has(j)) {
      const li = common.find(([, r]) => r === j)[0];
      ops.push({ li, ri: j });
    } else if (relocatedRi.has(j)) {
      const li = [...relocated.entries()].find(([, r]) => r === j)[0];
      ops.push({ li, ri: j });
    } else {
      ops.push({ li: null, ri: j }); // added
    }
  }
  // Trailing pure removals, in left order, appended after the new document.
  for (const li of pendingRemoves) ops.push({ li, ri: null });

  // Fuse leftover remove+add pairs (elements edited in place, anywhere in the
  // array) into single `changed` ops so a value edit reads as one change rather
  // than a delete plus an insert. Only aligned 1-for-1 leftovers are fused.
  return fuseEdits(ops);
}

// Merge leftover unmatched removes with leftover unmatched adds, one-for-one in
// order, into single `changed` ops. Anything past the aligned count stays a pure
// add/remove.
function fuseEdits(ops) {
  const hasAdd = ops.some((o) => o.li == null && o.ri != null);
  const hasRemove = ops.some((o) => o.li != null && o.ri == null);
  if (!hasAdd || !hasRemove) return ops;
  const addOps = ops.filter((o) => o.li == null && o.ri != null);
  const remOps = ops.filter((o) => o.li != null && o.ri == null);
  const fuse = Math.min(addOps.length, remOps.length);
  if (fuse === 0) return ops;
  let fused = 0;
  const out = [];
  const remQueue = remOps.slice(0, fuse).map((o) => o.li);
  for (const o of ops) {
    if (o.li == null && o.ri != null && fused < fuse) {
      out.push({ li: remQueue[fused], ri: o.ri });
      fused++;
    } else if (o.li != null && o.ri == null && remQueue.includes(o.li) && remQueue.indexOf(o.li) < fuse) {
      // skip — already fused into a changed op above
    } else {
      out.push(o);
    }
  }
  return out;
}

// Given the matched (li,ri) pairs of an array plan, decide which matched pairs
// are GENUINE moves. An element whose index merely shifted because items were
// inserted/removed before it is NOT a move; only elements that jump out of the
// left→right relative order are. We compute this via the longest increasing
// subsequence of left-indices taken in right order: pairs ON the LIS keep their
// order and are not moves; the rest are the minimal set of moves.
export function markMoves(ops) {
  const matched = ops.filter((o) => o.li != null && o.ri != null);
  // Order matched pairs by right index (their order in the new document).
  matched.sort((a, b) => a.ri - b.ri);
  const lis = longestIncreasingSubsequenceIdx(matched.map((m) => m.li));
  const onLis = new Set(lis);
  const moveSet = new Set(); // ri values that are genuine moves
  matched.forEach((m, k) => { if (!onLis.has(k)) moveSet.add(m.ri); });
  return moveSet;
}

// Returns the indices (into `arr`) that form one longest strictly-increasing
// subsequence. Standard O(n log n) patience algorithm.
function longestIncreasingSubsequenceIdx(arr) {
  const n = arr.length;
  if (n === 0) return [];
  const tails = [];      // tails[k] = index in arr of the smallest tail of an increasing subseq of length k+1
  const prev = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[tails[mid]] < arr[i]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    if (lo === tails.length) tails.push(i);
    else tails[lo] = i;
  }
  const out = [];
  let k = tails[tails.length - 1];
  while (k !== -1) { out.push(k); k = prev[k]; }
  return out.reverse();
}

// Produce the ordered match plan for two arrays. Each op is { li, ri } with null
// meaning "absent on that side", plus a `moved` flag on genuine relocations.
export function planArray(left, right) {
  const key = pickArrayKey(left, right);
  const strategy = key ? 'key' : 'lcs';
  const ops = key ? matchByKey(left, right, key) : matchByLcs(left, right);
  const moveSet = markMoves(ops);
  for (const op of ops) {
    op.moved = op.li != null && op.ri != null && moveSet.has(op.ri);
  }
  return key ? { strategy, key, ops } : { strategy, ops };
}

// ── The core recursive walk ──────────────────────────────────────────────────

// Union of object keys preserving left order then any new right-only keys.
function unionKeys(left, right) {
  const seen = new Set();
  const out = [];
  if (jsonType(left) === 'object') {
    for (const k of Object.keys(left)) {
      if (!seen.has(k)) { seen.add(k); out.push(k); }
    }
  }
  if (jsonType(right) === 'object') {
    for (const k of Object.keys(right)) {
      if (!seen.has(k)) { seen.add(k); out.push(k); }
    }
  }
  return out;
}

// Walk both sides in parallel, pushing nodes into `nodes`. Returns the rolled-up
// status for the (left,right) pair so a parent can summarise its subtree.
function walk(left, right, segments, depth, nodes) {
  const leftAbsent = isAbsent(left);
  const rightAbsent = isAbsent(right);
  const path = renderPath(segments);
  const seg = segments[segments.length - 1] || null;
  const base = {
    path,
    segments,
    depth,
    key: seg,
    label: segmentLabel(seg),
  };

  // Pure add / remove — an entire subtree that exists on only one side.
  if (leftAbsent && !rightAbsent) {
    nodes.push({ ...base, status: 'added', left: ABSENT, right, leftType: null, rightType: jsonType(right), container: isContainer(right) });
    return 'added';
  }
  if (rightAbsent && !leftAbsent) {
    nodes.push({ ...base, status: 'removed', left, right: ABSENT, leftType: jsonType(left), rightType: null, container: isContainer(left) });
    return 'removed';
  }

  const lt = jsonType(left);
  const rt = jsonType(right);

  // Type changed (e.g. string → number, object → array, scalar → object).
  if (lt !== rt) {
    nodes.push({ ...base, status: 'type-changed', left, right, leftType: lt, rightType: rt, container: false });
    return 'type-changed';
  }

  // Both are the same container type — recurse and emit a container node whose
  // childStatus summarises the subtree.
  if (lt === 'object') {
    const node = { ...base, status: 'container', kind: 'object', left, right, leftType: lt, rightType: rt, container: true, childStatus: 'unchanged' };
    nodes.push(node);
    const keys = unionKeys(left, right);
    const childStatuses = [];
    for (const k of keys) {
      const l = Object.prototype.hasOwnProperty.call(left, k) ? left[k] : ABSENT;
      const r = Object.prototype.hasOwnProperty.call(right, k) ? right[k] : ABSENT;
      childStatuses.push(walk(l, r, [...segments, { kind: 'key', value: k }], depth + 1, nodes));
    }
    node.childStatus = rollupStatus(childStatuses);
    return node.childStatus === 'unchanged' ? 'unchanged' : 'container-changed';
  }

  if (lt === 'array') {
    const node = { ...base, status: 'container', kind: 'array', left, right, leftType: lt, rightType: rt, container: true, childStatus: 'unchanged', arrayStrategy: null };
    nodes.push(node);
    const plan = planArray(left, right);
    node.arrayStrategy = plan.strategy;
    const childStatuses = [];
    for (const op of plan.ops) {
      const hasLeft = op.li != null;
      const hasRight = op.ri != null;
      // Path uses the new (right) index when the element survives, else the old
      // (left) index for pure removals — so breadcrumbs point where the reader
      // will look in the resulting document.
      const idx = hasRight ? op.ri : op.li;
      const seg = { kind: 'index', value: idx };
      const childSegs = [...segments, seg];

      if (hasLeft && hasRight) {
        // Both sides present. A pair flagged `moved` by planArray is a GENUINE
        // reorder (jumped out of relative order), not merely index-shifted by an
        // insertion before it. When such a pair also has an identical value,
        // report it as `moved` rather than recursing into a no-op subtree, so a
        // reorder reads as intent, not noise. (If the value ALSO changed, we fall
        // through and recurse so the value change is what surfaces.)
        if (op.moved && deepEqual(left[op.li], right[op.ri])) {
          nodes.push({
            ...base, path: renderPath(childSegs), segments: childSegs, depth: depth + 1,
            key: seg, label: segmentLabel(seg),
            status: 'moved', left: left[op.li], right: right[op.ri],
            leftType: jsonType(left[op.li]), rightType: jsonType(right[op.ri]),
            container: isContainer(right[op.ri]), fromIndex: op.li, toIndex: op.ri,
          });
          childStatuses.push('moved');
          continue;
        }
        childStatuses.push(walk(left[op.li], right[op.ri], childSegs, depth + 1, nodes));
      } else if (hasRight) {
        childStatuses.push(walk(ABSENT, right[op.ri], childSegs, depth + 1, nodes));
      } else {
        childStatuses.push(walk(left[op.li], ABSENT, childSegs, depth + 1, nodes));
      }
    }
    node.childStatus = rollupStatus(childStatuses);
    return node.childStatus === 'unchanged' ? 'unchanged' : 'container-changed';
  }

  // Same scalar type — compare by value.
  if (left === right) {
    nodes.push({ ...base, status: 'unchanged', left, right, leftType: lt, rightType: rt, container: false });
    return 'unchanged';
  }
  nodes.push({ ...base, status: 'changed', left, right, leftType: lt, rightType: rt, container: false });
  return 'changed';
}

// ── Public entry point ───────────────────────────────────────────────────────

// diff(a, b) → { nodes, summary }
// `nodes` is a flat, pre-order list (parents before children) ready to render
// as an indented tree. `summary` counts each leaf status.
export function diff(a, b) {
  const nodes = [];
  walk(a, b, [], 0, nodes);
  const summary = summarize(nodes);
  return { nodes, summary };
}

export function summarize(nodes) {
  const summary = { added: 0, removed: 0, changed: 0, 'type-changed': 0, moved: 0, unchanged: 0, containers: 0, total: 0 };
  for (const n of nodes) {
    if (n.status === 'container') { summary.containers++; continue; }
    summary[n.status] = (summary[n.status] || 0) + 1;
    summary.total++;
  }
  return summary;
}

// True when the two values are structurally identical (no leaf differences).
// A pure `moved` counts as a difference (order changed) even though every value
// is preserved — the documents are not byte-identical.
export function isIdentical(summary) {
  return summary.added === 0 && summary.removed === 0 &&
    summary.changed === 0 && summary['type-changed'] === 0 &&
    (summary.moved || 0) === 0;
}
