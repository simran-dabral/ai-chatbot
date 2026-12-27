import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

let server;
let base;
let sent;

const fakeFetch = async (url, options) => {
  sent = JSON.parse(options.body);
  if (url.includes('/genai/')) {
    const finishReason = sent.prompt === 'blocked' ? 'CONTENT_FILTERED' : 'SUCCESS';
    return Response.json({ artifacts: [{ base64: '/9j/abc', finishReason }] });
  }
  return new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n');
};

before(async () => {
  process.env.NVIDIA_API_KEY = 'test-key';
  server = createApp(fakeFetch);
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

const post = (body, path = '/api/chat') =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('serves the page', async () => {
  const res = await fetch(base);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Nemotron Chat/);
});

test('does not serve private files', async () => {
  for (const path of ['/.env', '/server.js', '/..%2f.env']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
});

test('streams the reply and adds the system prompt', async () => {
  const res = await post({ messages: [{ role: 'user', content: 'Hello' }] });
  assert.match(await res.text(), /"content":"Hi"/);
  assert.equal(sent.messages[0].role, 'system');
  assert.equal(sent.chat_template_kwargs.enable_thinking, false);
});

test('rejects bad messages', async () => {
  assert.equal((await post({ messages: [] })).status, 400);
  assert.equal((await post({ messages: [{ role: 'system', content: 'x' }] })).status, 400);
});

test('returns a generated image', async () => {
  const res = await post({ prompt: 'a sunflower' }, '/api/image');
  assert.equal((await res.json()).image, 'data:image/jpeg;base64,/9j/abc');
});

test('reports a filtered or empty image prompt', async () => {
  assert.equal((await post({ prompt: 'blocked' }, '/api/image')).status, 422);
  assert.equal((await post({ prompt: ' ' }, '/api/image')).status, 400);
});
