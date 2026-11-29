import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError } from '../src/logic/api.js';

// Replace the global fetch for one test; record what was requested.
function stubFetch(t, respond) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, ...options });
    return respond();
  });
  return requests;
}
const reply = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('api sends the query and JSON body, and returns the parsed reply', async (t) => {
  const requests = stubFetch(t, () => reply(200, { mtimeMs: 12.5 }));
  const data = await api('PUT', '/api/file', { path: '/my docs/a & b.md' }, { content: 'x' });
  assert.deepEqual(data, { mtimeMs: 12.5 });
  assert.equal(requests[0].url, '/api/file?path=%2Fmy+docs%2Fa+%26+b.md');
  assert.equal(requests[0].method, 'PUT');
  assert.equal(requests[0].body, '{"content":"x"}');
  assert.equal(requests[0].headers['Content-Type'], 'application/json');
});

test('an error reply becomes an ApiError with the status and the server\'s message', async (t) => {
  // disk.js tells a conflict (409) from other failures by this status.
  stubFetch(t, () => reply(409, { error: 'file changed on disk' }));
  await assert.rejects(api('PUT', '/api/file'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.deepEqual([error.status, error.message], [409, 'file changed on disk']);
    return true;
  });
});

test('an unreachable server is status 0 with a plain message', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(api('GET', '/api/stat'), (error) => {
    assert.deepEqual([error.status, error.message], [0, 'cannot reach the txted server']);
    return true;
  });
});

test('a reply that is not JSON is reported as such, not as a syntax error', async (t) => {
  // Happens when another program has taken over the server's port.
  stubFetch(t, () => reply(200, '<html>some other server</html>'));
  await assert.rejects(api('GET', '/api/config'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.match(error.message, /unexpected reply from the server \(HTTP 200, not JSON\)/);
    return true;
  });
});

test('a request can be marked to outlive the page, and is not unless asked', async (t) => {
  // A draft sent while the tab closes: Safari drops an ordinary request at that moment.
  const requests = stubFetch(t, () => reply(200, {}));
  await api('PUT', '/api/draft', { path: '/a.md' }, { content: 'x' }, { keepalive: true });
  await api('PUT', '/api/draft', { path: '/a.md' }, { content: 'x' });
  assert.deepEqual(requests.map((request) => request.keepalive), [true, false]);
});
