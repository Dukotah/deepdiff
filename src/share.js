// share.js — client-side-only shareable-link encoding. The two blobs are packed
// into the URL hash (never a query string, so they are never sent to a server
// in the request line, and never leave the browser). Pure module.
//
// Encoding: UTF-8 → base64url. We keep it dependency-free and reversible. Large
// payloads simply produce long hashes; callers may choose not to write a hash
// past a size threshold (see MAX_HASH_BYTES).

export const MAX_HASH_BYTES = 30000; // guard against absurd URL lengths

// base64url helpers that work identically in browsers (btoa/atob) and node
// (Buffer). We detect which is available without touching a browser global at
// import time.
function toBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  // eslint-disable-next-line no-undef
  return btoa(binary);
}

function fromBase64(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  // eslint-disable-next-line no-undef
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(b64url) {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bytes = fromBase64(b64);
  return new TextDecoder().decode(bytes);
}

// Encode a { left, right } pair (raw text) into a hash string (no leading '#').
export function encodeState({ left = '', right = '' }) {
  const payload = JSON.stringify({ v: 1, l: left, r: right });
  const encoded = b64urlEncode(payload);
  return `d=${encoded}`;
}

// Decode a hash string (with or without leading '#') back into { left, right }.
// Returns null when there is nothing decodable.
export function decodeState(hash) {
  if (!hash) return null;
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(h);
  const d = params.get('d');
  if (!d) return null;
  try {
    const json = b64urlDecode(d);
    const obj = JSON.parse(json);
    if (!obj || typeof obj !== 'object') return null;
    return { left: typeof obj.l === 'string' ? obj.l : '', right: typeof obj.r === 'string' ? obj.r : '' };
  } catch {
    return null;
  }
}

// Byte length of the hash we would write — lets callers skip oversize links.
export function hashByteLength(state) {
  return new TextEncoder().encode(encodeState(state)).length;
}
