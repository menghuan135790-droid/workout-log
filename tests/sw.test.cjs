const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const base = 'https://example.test/workout-log/';

function worker() {
  const listeners = {}, entries = new Map(), removed = [], precached = [];
  let network = async () => { throw new Error('offline'); };
  const key = value => typeof value === 'string' ? new URL(value, base).href : value.url;
  const cache = {
    addAll: async requests => {
      for (const request of requests) {
        const relative = new URL(request.url).pathname.slice('/workout-log/'.length) || 'index.html';
        assert.ok(fs.existsSync(path.join(root, relative)), 'Missing offline asset: ' + relative);
        assert.equal(request.cache, 'reload');
        precached.push(relative); entries.set(request.url, { asset: relative });
      }
    },
    put: async (request, response) => entries.set(key(request), response)
  };
  const context = {
    self: { location: { origin: 'https://example.test' }, addEventListener: (name, fn) => { listeners[name] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
    caches: { open: async () => cache, match: async request => entries.get(key(request)), keys: async () => ['unrelated-app', 'workout-shell-v1', 'workout-shell-v3-simple-training'], delete: async name => { removed.push(name); } },
    Request: class { constructor(url, options) { this.url = new URL(url, base).href; this.cache = options.cache; } },
    URL, Response: { error: () => ({ networkError: true }) }, fetch: request => network(request)
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), context);
  const lifecycle = async name => { let promise; listeners[name]({ waitUntil: p => { promise = p; } }); await promise; };
  const request = async (url, mode = 'navigate', method = 'GET') => {
    let response; const waits = [];
    listeners.fetch({ request: { url: new URL(url, base).href, mode, method }, respondWith: p => { response = p; }, waitUntil: p => waits.push(p) });
    const result = await response; await Promise.all(waits); return result;
  };
  return { lifecycle, request, entries, removed, precached, network: fn => { network = fn; } };
}

test('offline installation includes every script needed by the new page', async () => {
  const w = worker(); await w.lifecycle('install');
  const scripts = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
  for (const script of scripts) assert.ok(w.precached.includes(script));
  assert.equal((await w.request('./app.js', 'cors')).asset, 'app.js');
});

test('cache activation preserves unrelated applications on the same origin', async () => {
  const w = worker(); await w.lifecycle('activate');
  assert.deepEqual(w.removed, ['workout-shell-v1']);
});

test('offline navigation falls back to the app, but missing scripts never receive HTML', async () => {
  const w = worker(); await w.lifecycle('install');
  assert.equal((await w.request('./offline-route')).asset, 'index.html');
  assert.equal((await w.request('./missing.js', 'cors')).networkError, true);
  assert.equal(await w.request('https://other.test/file.js', 'cors'), undefined);
});

test('HTTP failures are not saved as working offline assets', async () => {
  const w = worker(); const failed = { ok: false, status: 404 };
  w.network(async () => failed);
  assert.equal(await w.request('./missing.js', 'cors'), failed);
  assert.equal(w.entries.has(base + 'missing.js'), false);
});
