// parse.js — safe JSON parsing with friendly, position-aware error messages.
// Pure module: no browser globals.

// parseJSON(text) → { ok:true, value } | { ok:false, error:{ message, line, column, snippet } }
export function parseJSON(text) {
  if (typeof text !== 'string') {
    return { ok: false, error: { message: 'Input is not text.', line: null, column: null, snippet: '' } };
  }
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: false, error: { message: 'Empty — paste some JSON.', line: null, column: null, snippet: '' } };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: describeError(text, e) };
  }
}

// Turn a raw SyntaxError into a line/column-aware, human-friendly report.
export function describeError(text, err) {
  const raw = err && err.message ? String(err.message) : 'Invalid JSON.';
  let pos = extractPosition(raw);
  if (pos == null) pos = guessPosition(text);
  let line = null;
  let column = null;
  let snippet = '';
  if (pos != null && pos >= 0) {
    const loc = positionToLineCol(text, pos);
    line = loc.line;
    column = loc.column;
    snippet = makeSnippet(text, loc.line, loc.column);
  }
  return { message: humanize(raw), line, column, snippet };
}

// V8 / SpiderMonkey embed a character position in the message. Grab it.
function extractPosition(msg) {
  // Node/V8: "... at position 42" or "... at position 42 (line 3 column 5)"
  let m = /at position (\d+)/.exec(msg);
  if (m) return Number(m[1]);
  return null;
}

// Fallback: rough heuristic for the first structurally-suspect character.
function guessPosition(text) {
  // If it ends mid-token (trailing comma, unclosed brace) point at the end.
  return Math.max(0, text.length - 1);
}

export function positionToLineCol(text, pos) {
  let line = 1;
  let column = 1;
  const limit = Math.min(pos, text.length);
  for (let i = 0; i < limit; i++) {
    if (text[i] === '\n') { line++; column = 1; }
    else column++;
  }
  return { line, column };
}

// Build a two-line snippet: the offending source line plus a caret marker.
export function makeSnippet(text, line, column) {
  const lines = text.split('\n');
  const src = lines[line - 1] || '';
  const caretPad = ' '.repeat(Math.max(0, column - 1));
  return `${src}\n${caretPad}^`;
}

// Rewrite terse engine errors into something a developer can act on.
export function humanize(raw) {
  const lower = raw.toLowerCase();
  if (lower.includes('unexpected end')) {
    return 'Unexpected end of input — a bracket, brace, or quote is probably unclosed.';
  }
  if (lower.includes("expected ',' or '}'") || lower.includes("expected ',' or ']'")) {
    return raw.replace(/ in JSON.*$/i, '') + ' (missing comma, or a trailing comma?).';
  }
  if (/unexpected token ['"]?,/.test(lower) || lower.includes('trailing comma')) {
    return 'Unexpected comma — JSON does not allow trailing commas.';
  }
  if (lower.includes('unexpected token')) {
    // Strip the volatile "in JSON at position N" tail; we report line/col ourselves.
    return raw.replace(/ in JSON at position.*$/i, '') + '.';
  }
  if (lower.includes('double-quoted') || lower.includes("property name")) {
    return 'Property names must be wrapped in double quotes.';
  }
  // Generic fallback: strip any volatile "... at position N (line/column ...)"
  // tail so we do not duplicate the location we already report separately.
  const cleaned = raw.replace(/\s+(?:in JSON\s+)?at position \d+.*$/i, '').trim();
  const out = cleaned || raw;
  return out.endsWith('.') ? out : out + '.';
}

// Convenience: parse both sides at once for the UI.
export function parseBoth(leftText, rightText) {
  return { left: parseJSON(leftText), right: parseJSON(rightText) };
}
