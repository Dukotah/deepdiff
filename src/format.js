// format.js — pure helpers for rendering diff values as short, readable strings.
// No browser globals; safe to unit-test under node.

import { jsonType, isAbsent } from './diff.js';

// A compact, single-line preview of any JSON value, truncated for the tree.
// Strings are quoted; containers show a size hint like {3} or [5].
export function preview(value, maxLen = 60) {
  if (isAbsent(value)) return '∅';
  const t = jsonType(value);
  if (t === 'string') return truncate(JSON.stringify(value), maxLen);
  if (t === 'number' || t === 'boolean') return String(value);
  if (t === 'null') return 'null';
  if (t === 'array') return `[ ${value.length} ${value.length === 1 ? 'item' : 'items'} ]`;
  if (t === 'object') {
    const n = Object.keys(value).length;
    return `{ ${n} ${n === 1 ? 'key' : 'keys'} }`;
  }
  return String(value);
}

// Full pretty JSON (used in the expanded/inline value cells).
export function pretty(value, indent = 2) {
  if (isAbsent(value)) return '';
  try {
    return JSON.stringify(value, null, indent);
  } catch {
    return String(value);
  }
}

export function truncate(str, maxLen = 60) {
  if (typeof str !== 'string') str = String(str);
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 1) + '…';
}

// Map a node status to a short human label + a stable css-class suffix.
const STATUS_META = {
  added: { label: 'added', cls: 'added', sign: '+' },
  removed: { label: 'removed', cls: 'removed', sign: '−' },
  changed: { label: 'changed', cls: 'changed', sign: '~' },
  'type-changed': { label: 'type changed', cls: 'type-changed', sign: '≠' },
  moved: { label: 'moved', cls: 'moved', sign: '⇄' },
  unchanged: { label: 'unchanged', cls: 'unchanged', sign: ' ' },
  container: { label: 'container', cls: 'container', sign: ' ' },
};

export function statusMeta(status) {
  return STATUS_META[status] || STATUS_META.unchanged;
}

// One-line English summary of the whole diff, e.g.
// "3 added · 1 removed · 2 changed" — or "No differences".
export function summaryLine(summary) {
  const parts = [];
  if (summary.added) parts.push(`${summary.added} added`);
  if (summary.removed) parts.push(`${summary.removed} removed`);
  if (summary.changed) parts.push(`${summary.changed} changed`);
  if (summary['type-changed']) parts.push(`${summary['type-changed']} type changed`);
  if (summary.moved) parts.push(`${summary.moved} moved`);
  if (parts.length === 0) return 'No differences — the two documents are structurally identical.';
  return parts.join(' · ');
}
