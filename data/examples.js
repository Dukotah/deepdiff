// examples.js — ready-to-load sample pairs that showcase every diff status.
// Pure data; imported by index.html and available to tests.

export const EXAMPLES = [
  {
    id: 'api-response',
    label: 'API response v1 → v2',
    hint: 'A user object gains a field, changes a value, and drops another.',
    left: JSON.stringify({
      id: 42,
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      role: 'user',
      active: true,
      tags: ['engineering', 'beta'],
      profile: { city: 'London', posts: 12 },
    }, null, 2),
    right: JSON.stringify({
      id: 42,
      name: 'Ada Lovelace',
      email: 'ada@analytical.io',
      role: 'admin',
      active: true,
      tags: ['engineering', 'beta', 'staff'],
      profile: { city: 'London', posts: 13, verified: true },
      lastLogin: '2026-08-19T09:00:00Z',
    }, null, 2),
  },
  {
    id: 'config',
    label: 'Config: dev → prod',
    hint: 'Environment config where types and nested values shift.',
    left: JSON.stringify({
      env: 'development',
      debug: true,
      workers: '2',
      db: { host: 'localhost', port: 5432, ssl: false },
      features: { newCheckout: false, darkMode: true },
    }, null, 2),
    right: JSON.stringify({
      env: 'production',
      debug: false,
      workers: 8,
      db: { host: 'db.internal', port: 5432, ssl: true, pool: 20 },
      features: { newCheckout: true, darkMode: true },
    }, null, 2),
  },
  {
    id: 'array-reorder',
    label: 'Array: keyed reorder',
    hint: 'Smart array diffing — items matched by sku, so a reorder + one edit reads as "moved" + "changed", not a cascade.',
    left: JSON.stringify({
      items: [
        { sku: 'A1', qty: 1 },
        { sku: 'B2', qty: 5 },
        { sku: 'C3', qty: 2 },
      ],
    }, null, 2),
    right: JSON.stringify({
      items: [
        { sku: 'C3', qty: 2 },
        { sku: 'A1', qty: 3 },
        { sku: 'B2', qty: 5 },
      ],
    }, null, 2),
  },
  {
    id: 'array-insert',
    label: 'Array: front insert',
    hint: 'The classic API-list case — one item prepended. LCS matching shows a single "added", not a whole shifted cascade.',
    left: JSON.stringify({
      log: ['boot', 'connect', 'ready'],
    }, null, 2),
    right: JSON.stringify({
      log: ['init', 'boot', 'connect', 'ready'],
    }, null, 2),
  },
  {
    id: 'identical',
    label: 'Identical documents',
    hint: 'Proves the "no differences" path — same data, different key order.',
    left: JSON.stringify({ a: 1, b: 2, c: { d: 3 } }, null, 2),
    right: JSON.stringify({ c: { d: 3 }, b: 2, a: 1 }, null, 2),
  },
];

export function getExample(id) {
  return EXAMPLES.find((e) => e.id === id) || null;
}
