// app.js — thin DOM glue. All real logic lives in the pure modules it imports.
// Pasted JSON is only ever inserted via textContent (never innerHTML), so there
// is no XSS surface from user data.

import { diff, isAbsent, isIdentical } from './diff.js';
import { parseJSON } from './parse.js';
import { preview, pretty, statusMeta, summaryLine } from './format.js';
import { encodeState, decodeState, hashByteLength, MAX_HASH_BYTES } from './share.js';
import { diffToText, diffToMarkdown, summaryText } from './export.js';
import { EXAMPLES, getExample } from '../data/examples.js';

const $ = (id) => document.getElementById(id);

const state = {
  showUnchanged: true,
  filter: 'all', // all | added | removed | changed | moved
  // Set of container paths the user has explicitly collapsed. Everything else
  // follows the default rule (unchanged subtrees collapsed, changed ones open).
  collapsed: new Set(),
  // 'all' after Expand all, 'unchanged' after Collapse unchanged, null = default.
  foldMode: null,
  lastNodes: [],
  lastSummary: null,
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
  refreshShareButton();

  if (!lok || !rok) {
    output.innerHTML = '';
    summaryEl.hidden = true;
    emptyEl.hidden = false;
    emptyEl.textContent = 'Fix the JSON above to see the diff.';
    state.lastNodes = [];
    state.lastSummary = null;
    setExportEnabled(false);
    return;
  }

  const { nodes, summary } = diff(lr.value, rr.value);
  state.lastNodes = nodes;
  state.lastSummary = summary;
  renderSummary(summary);
  renderTree(nodes, summary);
  setExportEnabled(!isIdentical(summary));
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
    ['moved', summary.moved],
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

// Build a nested tree from the flat, pre-order node list using `depth`. Each
// returned wrapper is { node, children: [...] }.
function nestNodes(nodes) {
  const roots = [];
  const stack = []; // wrappers whose subtree we are still inside
  for (const node of nodes) {
    const wrapper = { node, children: [] };
    while (stack.length && stack[stack.length - 1].node.depth >= node.depth) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(wrapper);
    else roots.push(wrapper);
    if (node.status === 'container') stack.push(wrapper);
  }
  return roots;
}

// Default collapse rule: fold container subtrees whose rolled-up childStatus is
// 'unchanged'. Expand all / Collapse unchanged override via foldMode, and any
// explicit user toggle wins over both (tracked in state.collapsed).
function isCollapsed(node) {
  if (state.collapsed.has('!open:' + node.path)) return false; // user forced open
  if (state.collapsed.has(node.path)) return true;             // user forced closed
  if (state.foldMode === 'all') return false;
  if (state.foldMode === 'unchanged') return node.childStatus === 'unchanged';
  return node.childStatus === 'unchanged'; // default
}

// Does this subtree contain any node passing the current filter? Used so that a
// filter (e.g. "Added only") still shows the container scaffolding leading to a
// match, and hides containers with nothing inside.
function subtreeHasMatch(wrapper) {
  if (wrapper.node.status !== 'container' && passesFilter(wrapper.node)) {
    // A leaf that both passes the filter and (for unchanged) is allowed.
    if (state.filter === 'all' && state.showUnchanged) return true;
    if (wrapper.node.status === 'unchanged') return state.showUnchanged && state.filter === 'all';
    return true;
  }
  for (const c of wrapper.children) if (subtreeHasMatch(c)) return true;
  return false;
}

function renderTree(nodes, summary) {
  output.innerHTML = '';
  if (isIdentical(summary)) {
    emptyEl.hidden = false;
    emptyEl.textContent = '✓ No differences — the two documents are structurally identical.';
    return;
  }
  emptyEl.hidden = true;

  const roots = nestNodes(nodes);
  const list = document.createElement('ul');
  list.className = 'tree';
  let shown = 0;
  for (const w of roots) shown += renderWrapper(w, list);

  if (shown === 0) {
    const none = document.createElement('li');
    none.className = 'tree-empty';
    none.textContent = 'No nodes match the current filter.';
    list.appendChild(none);
  }
  output.appendChild(list);
}

// Render one wrapper (and its subtree) into `parentEl`. Returns the number of
// change/leaf rows actually rendered beneath (for the "no matches" fallback).
function renderWrapper(wrapper, parentEl) {
  const { node } = wrapper;

  if (node.status === 'container') {
    if (!subtreeHasMatch(wrapper)) return 0;
    const li = document.createElement('li');
    li.className = 'tree-item';
    const collapsed = isCollapsed(node);
    const row = renderNode(node, { collapsible: true, collapsed });
    li.appendChild(row);

    const childList = document.createElement('ul');
    childList.className = 'tree-children';
    childList.hidden = collapsed;
    let shown = 0;
    for (const c of wrapper.children) shown += renderWrapper(c, childList);
    li.appendChild(childList);
    parentEl.appendChild(li);
    return shown;
  }

  // Leaf.
  if (!passesFilter(node)) return 0;
  const li = document.createElement('li');
  li.className = 'tree-item';
  li.appendChild(renderNode(node, { collapsible: false }));
  parentEl.appendChild(li);
  return 1;
}

function renderNode(node, opts = {}) {
  const row = document.createElement('div');
  if (node.status === 'container') {
    row.className = `node node-container node-container-${node.childStatus}`;
  } else {
    row.className = `node node-${node.status}`;
  }
  row.style.setProperty('--depth', String(node.depth));

  if (opts.collapsible) {
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'fold-toggle';
    fold.setAttribute('aria-expanded', String(!opts.collapsed));
    fold.setAttribute('aria-label', (opts.collapsed ? 'Expand ' : 'Collapse ') + node.path);
    fold.textContent = opts.collapsed ? '▸' : '▾';
    fold.addEventListener('click', () => toggleFold(node));
    row.appendChild(fold);
  } else {
    const gutter = document.createElement('span');
    gutter.className = 'gutter';
    gutter.textContent = statusMeta(node.status).sign;
    gutter.setAttribute('aria-hidden', 'true');
    row.appendChild(gutter);
  }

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
  } else if (node.status === 'moved') {
    const moved = document.createElement('span');
    moved.className = 'moved-note';
    moved.textContent = `moved: [${node.fromIndex}] → [${node.toIndex}]`;
    row.appendChild(moved);
  } else {
    row.appendChild(renderValues(node));
  }
  return row;
}

// Flip a container's collapsed state, remembering the explicit choice so it
// survives re-renders and overrides the default/fold-mode rule.
function toggleFold(node) {
  const currentlyCollapsed = isCollapsed(node);
  state.collapsed.delete(node.path);
  state.collapsed.delete('!open:' + node.path);
  if (currentlyCollapsed) state.collapsed.add('!open:' + node.path);
  else state.collapsed.add(node.path);
  if (state.lastSummary) renderTree(state.lastNodes, state.lastSummary);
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

// ── Export the diff itself ───────────────────────────────────────────────────
function setExportEnabled(on) {
  for (const id of ['copy-text-btn', 'copy-md-btn', 'copy-summary-btn']) {
    const b = $(id);
    if (b) b.disabled = !on;
  }
}

function flashExportNote(msg) {
  const note = $('export-note');
  if (!note) return;
  note.hidden = false;
  note.textContent = msg;
  clearTimeout(flashExportNote._t);
  flashExportNote._t = setTimeout(() => { note.hidden = true; }, 2200);
}

async function copyDiffText() {
  if (!state.lastNodes.length) return;
  await copyText(diffToText(state.lastNodes));
  flashExportNote('Diff copied as text — paste it anywhere.');
}
async function copyDiffMarkdown() {
  if (!state.lastSummary) return;
  await copyText(diffToMarkdown(state.lastNodes, state.lastSummary));
  flashExportNote('Copied as a Markdown ```diff block — ready for a PR or Slack.');
}
async function copyDiffSummary() {
  if (!state.lastSummary) return;
  await copyText(summaryText(state.lastSummary));
  flashExportNote('Summary copied.');
}

// ── Theme (light / dark / auto), persisted ───────────────────────────────────
const THEMES = ['auto', 'light', 'dark'];
const THEME_KEY = 'deepdiff:theme';
function currentTheme() {
  try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch { return 'auto'; }
}
function applyTheme(theme) {
  const t = THEMES.includes(theme) ? theme : 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  const btn = $('theme-btn');
  if (btn) btn.textContent = 'Theme: ' + t.charAt(0).toUpperCase() + t.slice(1);
  try { localStorage.setItem(THEME_KEY, t); } catch { /* storage blocked */ }
}
function cycleTheme() {
  const i = THEMES.indexOf(currentTheme());
  applyTheme(THEMES[(i + 1) % THEMES.length]);
}

// ── File input / drag-and-drop ───────────────────────────────────────────────
function loadFileInto(file, targetInput) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => { targetInput.value = String(reader.result || ''); run(); };
  reader.readAsText(file);
}

function wireFilePanel(inputId, panelId, textarea) {
  const fileInput = $(inputId);
  if (fileInput) {
    fileInput.addEventListener('change', () => {
      loadFileInto(fileInput.files && fileInput.files[0], textarea);
      fileInput.value = ''; // allow re-picking the same file
    });
  }
  const panel = $(panelId);
  if (!panel) return;
  panel.addEventListener('dragover', (e) => { e.preventDefault(); panel.classList.add('drag-over'); });
  panel.addEventListener('dragleave', () => panel.classList.remove('drag-over'));
  panel.addEventListener('drop', (e) => {
    e.preventDefault();
    panel.classList.remove('drag-over');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadFileInto(file, textarea);
  });
}

// ── URL hash (shareable, client-side only) ───────────────────────────────────
let suppressHashRead = false;

// True when the current inputs are too large to encode in a URL hash. The share
// button relabels itself in this state instead of silently copying a link that
// restores nothing.
function shareTooLarge({ left, right }) {
  return hashByteLength({ left, right }) > MAX_HASH_BYTES;
}

function refreshShareButton() {
  const btn = $('share-btn');
  if (!btn) return;
  if (shareTooLarge(readInputs())) {
    btn.disabled = true;
    btn.textContent = 'Too large to share via URL';
    btn.title = 'These documents exceed the safe URL length. Use “Load file” / drag-and-drop to share the files directly instead.';
  } else {
    btn.disabled = false;
    btn.textContent = 'Copy share link';
    btn.title = 'Copy a shareable link (encoded in the URL, never sent to a server)';
  }
}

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

  // Fold controls.
  $('expand-all').addEventListener('click', () => {
    state.foldMode = 'all';
    state.collapsed.clear();
    if (state.lastSummary) renderTree(state.lastNodes, state.lastSummary);
  });
  $('collapse-all').addEventListener('click', () => {
    state.foldMode = 'unchanged';
    state.collapsed.clear();
    if (state.lastSummary) renderTree(state.lastNodes, state.lastSummary);
  });

  // Export controls.
  $('copy-text-btn').addEventListener('click', copyDiffText);
  $('copy-md-btn').addEventListener('click', copyDiffMarkdown);
  $('copy-summary-btn').addEventListener('click', copyDiffSummary);

  // Theme toggle.
  $('theme-btn').addEventListener('click', cycleTheme);

  // File input + drag-and-drop.
  wireFilePanel('left-file', 'left-panel', leftInput);
  wireFilePanel('right-file', 'right-panel', rightInput);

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
    if (shareTooLarge(readInputs())) return; // button is disabled/relabelled anyway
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
applyTheme(currentTheme());
buildExampleButtons();
wireControls();
if (!readHash()) {
  // First visit with no shared state — preload a friendly example.
  const ex = EXAMPLES[0];
  leftInput.value = ex.left;
  rightInput.value = ex.right;
}
run();
