// diff.js — the pure deep-diff engine. Zero browser globals; imports & runs under node.
//
// Given two already-parsed JSON values, produce a flat, ordered list of nodes.
// Each node describes one path in the merged tree and carries a `status`:
//   'added'        — present only on the right (new)
//   'removed'      — present only on the left (old)
//   'changed'      — present on both, same type, different scalar value
//   'type-changed' — present on both, different JSON type
//   'unchanged'    — present on both, deeply equal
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
  for (const s of statuses) {
    if (s === 'changed' || s === 'type-changed') seenChange = true;
    else if (s === 'added') seenAdd = true;
    else if (s === 'removed') seenRemove = true;
    else if (s === 'container-changed') seenChange = true;
  }
  if (seenChange) return 'changed';
  if (seenAdd && seenRemove) return 'changed';
  if (seenAdd) return 'added';
  if (seenRemove) return 'removed';
  return 'unchanged';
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
    const node = { ...base, status: 'container', kind: 'array', left, right, leftType: lt, rightType: rt, container: true, childStatus: 'unchanged' };
    nodes.push(node);
    const max = Math.max(left.length, right.length);
    const childStatuses = [];
    for (let i = 0; i < max; i++) {
      const l = i < left.length ? left[i] : ABSENT;
      const r = i < right.length ? right[i] : ABSENT;
      childStatuses.push(walk(l, r, [...segments, { kind: 'index', value: i }], depth + 1, nodes));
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
  const summary = { added: 0, removed: 0, changed: 0, 'type-changed': 0, unchanged: 0, containers: 0, total: 0 };
  for (const n of nodes) {
    if (n.status === 'container') { summary.containers++; continue; }
    summary[n.status] = (summary[n.status] || 0) + 1;
    summary.total++;
  }
  return summary;
}

// True when the two values are structurally identical (no leaf differences).
export function isIdentical(summary) {
  return summary.added === 0 && summary.removed === 0 &&
    summary.changed === 0 && summary['type-changed'] === 0;
}
