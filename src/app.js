// app.js — thin DOM glue. All real logic lives in the pure modules it imports.
// Pasted JSON is only ever inserted via textContent (never innerHTML), so there
// is no XSS surface from user data.

import { diff, isAbsent, isIdentical } from './diff.js';
import { parseJSON } from './parse.js';
import { preview, pretty, statusMeta, summaryLine } from './format.js';
import { encodeState, decodeState, hashByteLength, MAX_HASH_BYTES } from './share.js';
import { EXAMPLES, getExample } from '../data/examples.js';

const $ = (id) => document.getElementById(id);

const state = {
  showUnchanged: true,
  filter: 'all', // all | added | removed | changed
};

// ── Element refs ─────────────────────────────────────────────────────────────
const leftInput = $('left-input');
const rightInput = $('right-input');
const leftErr = $('left-error');
const rightErr = $('right-error');
const output = $('diff-output');
const summaryEl = $('summary');
const emptyEl = $('empty-state');

// ── Debounced live diff ──────────────────────────────────────────────────────
let debounceTimer = null;
function scheduleRun() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(run, 140);
}

function readInputs() {
  return { left: leftInput.value, right: rightInput.value };
}

function showParseError(el, boxEl, result) {
  if (result.ok) {
    boxEl.hidden = true;
    boxEl.textContent = '';
    el.setAttribute('aria-invalid', 'false');
    return true;
  }
  el.setAttribute('aria-invalid', 'true');
  boxEl.hidden = false;
  boxEl.textContent = '';
  const msg = document.createElement('div');
  msg.className = 'err-msg';
  const loc = result.error.line != null ? ` (line ${result.error.line}, column ${result.error.column})` : '';
  msg.textContent = result.error.message + loc;
  boxEl.appendChild(msg);
  if (result.error.snippet) {
    const pre = document.createElement('pre');
    pre.className = 'err-snippet';
    pre.textContent = result.error.snippet;
    boxEl.appendChild(pre);
  }
  return false;
}

function run() {
  const { left, right } = readInputs();
  const lr = parseJSON(left);
  const rr = parseJSON(right);
  const lok = showParseError(leftInput, leftErr, lr);
  const rok = showParseError(rightInput, rightErr, rr);

  writeHash({ left, right });

  if (!lok || !rok) {
    output.innerHTML = '';
    summaryEl.hidden = true;
    emptyEl.hidden = false;
    emptyEl.textContent = 'Fix the JSON above to see the diff.';
    return;
  }

  const { nodes, summary } = diff(lr.value, rr.value);
  renderSummary(summary);
  renderTree(nodes, summary);
}

// ── Rendering ────────────────────────────────────────────────────────────────
function renderSummary(summary) {
  summaryEl.hidden = false;
  summaryEl.innerHTML = '';
  const line = document.createElement('span');
  line.className = 'summary-line';
  line.textContent = summaryLine(summary);
  summaryEl.appendChild(line);

  const pills = document.createElement('span');
  pills.className = 'pills';
  const defs = [
    ['added', summary.added],
    ['removed', summary.removed],
    ['changed', summary.changed],
    ['type-changed', summary['type-changed']],
  ];
  for (const [status, count] of defs) {
    if (!count) continue;
    const pill = document.createElement('span');
    pill.className = `pill pill-${status}`;
    pill.textContent = `${statusMeta(status).label}: ${count}`;
    pills.appendChild(pill);
  }
  summaryEl.appendChild(pills);
}

function passesFilter(node) {
  if (node.status === 'container') return true; // structural scaffolding
  if (!state.showUnchanged && node.status === 'unchanged') return false;
  if (state.filter === 'all') return true;
  if (state.filter === 'changed') return node.status === 'changed' || node.status === 'type-changed';
  return node.status === state.filter;
}

function renderTree(nodes, summary) {
  output.innerHTML = '';
  if (isIdentical(summary)) {
    emptyEl.hidden = false;
    emptyEl.textContent = '✓ No differences — the two documents are structurally identical.';
    return;
  }
  emptyEl.hidden = true;

  const list = document.createElement('div');
  list.className = 'tree';
  let shown = 0;
  for (const node of nodes) {
    if (!passesFilter(node)) continue;
    // Skip pure-unchanged containers when hiding unchanged, to reduce noise.
    if (node.status === 'container' && node.childStatus === 'unchanged' && !state.showUnchanged) continue;
    list.appendChild(renderNode(node));
    if (node.status !== 'container') shown++;
  }
  if (shown === 0) {
    const none = document.createElement('div');
    none.className = 'tree-empty';
    none.textContent = 'No nodes match the current filter.';
    list.appendChild(none);
  }
  output.appendChild(list);
}

function renderNode(node) {
  const row = document.createElement('div');
  if (node.status === 'container') {
    // Container rows get both `node-container` and the rolled-up tint class
    // `node-container-<childStatus>` (matches the CSS in styles/main.css).
    row.className = `node node-container node-container-${node.childStatus}`;
  } else {
    row.className = `node node-${node.status}`;
  }
  row.style.setProperty('--depth', String(node.depth));

  const gutter = document.createElement('span');
  gutter.className = 'gutter';
  gutter.textContent = node.status === 'container' ? ' ' : statusMeta(node.status).sign;
  gutter.setAttribute('aria-hidden', 'true');
  row.appendChild(gutter);

  const key = document.createElement('span');
  key.className = 'key';
  key.textContent = node.depth === 0 ? '$ (root)' : node.label;
  row.appendChild(key);

  const path = document.createElement('code');
  path.className = 'path';
  path.textContent = node.path;
  path.title = 'Click to copy JSON path';
  path.tabIndex = 0;
  path.setAttribute('role', 'button');
  path.setAttribute('aria-label', `Copy JSON path ${node.path}`);
  const doCopy = () => copyText(node.path, path);
  path.addEventListener('click', doCopy);
  path.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doCopy(); } });
  row.appendChild(path);

  if (node.status === 'container') {
    const badge = document.createElement('span');
    badge.className = `type-badge type-badge-${node.childStatus}`;
    badge.textContent = node.kind === 'array' ? 'array' : 'object';
    row.appendChild(badge);
  } else {
    row.appendChild(renderValues(node));
  }
  return row;
}

function renderValues(node) {
  const wrap = document.createElement('span');
  wrap.className = 'values';
  if (node.status === 'added') {
    wrap.appendChild(valueChip(node.right, 'right'));
  } else if (node.status === 'removed') {
    wrap.appendChild(valueChip(node.left, 'left'));
  } else if (node.status === 'unchanged') {
    wrap.appendChild(valueChip(node.left, 'same'));
  } else {
    // changed / type-changed — show old → new
    wrap.appendChild(valueChip(node.left, 'left'));
    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.textContent = '→';
    wrap.appendChild(arrow);
    wrap.appendChild(valueChip(node.right, 'right'));
    if (node.status === 'type-changed') {
      const t = document.createElement('span');
      t.className = 'type-note';
      t.textContent = `${node.leftType} → ${node.rightType}`;
      wrap.appendChild(t);
    }
  }
  return wrap;
}

function valueChip(value, side) {
  const chip = document.createElement('span');
  chip.className = `chip chip-${side}`;
  chip.textContent = isAbsent(value) ? '∅' : preview(value);
  const full = pretty(value);
  if (full && full !== chip.textContent) chip.title = full;
  return chip;
}

// ── Copy helpers ─────────────────────────────────────────────────────────────
async function copyText(text, flashEl) {
  try {
    await navigator.clipboard.writeText(text);
    if (flashEl) {
      flashEl.classList.add('copied');
      setTimeout(() => flashEl.classList.remove('copied'), 900);
    }
  } catch {
    /* clipboard blocked — ignore silently */
  }
}

// ── URL hash (shareable, client-side only) ───────────────────────────────────
let suppressHashRead = false;
function writeHash({ left, right }) {
  const st = { left, right };
  if (hashByteLength(st) > MAX_HASH_BYTES) {
    // Too big to share via URL; drop the hash so we do not create a broken link.
    if (location.hash) { suppressHashRead = true; history.replaceState(null, '', location.pathname + location.search); }
    return;
  }
  suppressHashRead = true;
  history.replaceState(null, '', '#' + encodeState(st));
}

function readHash() {
  const decoded = decodeState(location.hash);
  if (!decoded) return false;
  leftInput.value = decoded.left;
  rightInput.value = decoded.right;
  return true;
}

// ── Wiring ───────────────────────────────────────────────────────────────────
function loadExample(id) {
  const ex = getExample(id);
  if (!ex) return;
  leftInput.value = ex.left;
  rightInput.value = ex.right;
  run();
}

function buildExampleButtons() {
  const host = $('examples');
  for (const ex of EXAMPLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'example-btn';
    btn.textContent = ex.label;
    btn.title = ex.hint;
    btn.addEventListener('click', () => loadExample(ex.id));
    host.appendChild(btn);
  }
}

function wireControls() {
  leftInput.addEventListener('input', scheduleRun);
  rightInput.addEventListener('input', scheduleRun);

  const toggle = $('toggle-unchanged');
  toggle.addEventListener('change', () => { state.showUnchanged = toggle.checked; run(); });

  $('filter').addEventListener('change', (e) => { state.filter = e.target.value; run(); });

  $('swap-btn').addEventListener('click', () => {
    const tmp = leftInput.value;
    leftInput.value = rightInput.value;
    rightInput.value = tmp;
    run();
  });

  $('clear-btn').addEventListener('click', () => {
    leftInput.value = '';
    rightInput.value = '';
    run();
  });

  $('share-btn').addEventListener('click', () => {
    writeHash(readInputs());
    copyText(location.href, $('share-btn'));
    const note = $('share-note');
    note.hidden = false;
    setTimeout(() => { note.hidden = true; }, 2200);
  });

  window.addEventListener('hashchange', () => {
    if (suppressHashRead) { suppressHashRead = false; return; }
    if (readHash()) run();
  });
}

// ── Init ─────────────────────────────────────────────────────────────────────
buildExampleButtons();
wireControls();
if (!readHash()) {
  // First visit with no shared state — preload a friendly example.
  const ex = EXAMPLES[0];
  leftInput.value = ex.left;
  rightInput.value = ex.right;
}
run();
