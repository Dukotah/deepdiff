// export.js — pure serializers that turn a diff (nodes + summary) into copyable
// text so the result can leave the tab into a PR, an issue, or Slack. No browser
// globals; unit-testable under node.
//
// Three formats:
//   diffToText(nodes)     → a readable unified-by-path block, one line per change
//   diffToMarkdown(...)   → a fenced ```diff block with a summary heading
//   summaryText(summary)  → a single-line English summary

import { isAbsent } from './diff.js';
import { preview } from './format.js';

// A single change line, e.g.
//   ~ $.role: "user" -> "admin"
//   + $.lastLogin: "2026-..."
//   - $.profile.posts
//   ⇄ $.items[2]  (was [0])
//   ≠ $.workers: "2" -> 2   (string -> number)
export function lineFor(node) {
  const path = node.path === '$' ? '$ (root)' : node.path;
  switch (node.status) {
    case 'added':
      return `+ ${path}: ${preview(node.right, 120)}`;
    case 'removed':
      return `- ${path}: ${preview(node.left, 120)}`;
    case 'changed':
      return `~ ${path}: ${preview(node.left, 120)} -> ${preview(node.right, 120)}`;
    case 'type-changed':
      return `≠ ${path}: ${preview(node.left, 120)} -> ${preview(node.right, 120)}   (${node.leftType} -> ${node.rightType})`;
    case 'moved':
      return `⇄ ${path}   (moved from index ${node.fromIndex} to ${node.toIndex})`;
    default:
      return null; // unchanged / container — not a change line
  }
}

// Only the real change leaves, in the order they appear in the tree.
function changeNodes(nodes) {
  return nodes.filter((n) =>
    n.status === 'added' || n.status === 'removed' ||
    n.status === 'changed' || n.status === 'type-changed' || n.status === 'moved');
}

export function diffToText(nodes) {
  const lines = changeNodes(nodes).map(lineFor).filter(Boolean);
  if (lines.length === 0) return 'No differences — the two documents are structurally identical.';
  return lines.join('\n');
}

export function summaryText(summary) {
  const parts = [];
  if (summary.added) parts.push(`${summary.added} added`);
  if (summary.removed) parts.push(`${summary.removed} removed`);
  if (summary.changed) parts.push(`${summary.changed} changed`);
  if (summary['type-changed']) parts.push(`${summary['type-changed']} type-changed`);
  if (summary.moved) parts.push(`${summary.moved} moved`);
  if (parts.length === 0) return 'No differences.';
  return parts.join(', ');
}

// A Markdown block suitable for pasting into a PR or Slack: a bold summary line
// followed by a fenced ```diff code block (GitHub tints +/- lines automatically).
export function diffToMarkdown(nodes, summary) {
  const body = diffToText(nodes);
  const head = `**DeepDiff:** ${summaryText(summary)}`;
  return `${head}\n\n\`\`\`diff\n${body}\n\`\`\``;
}
