import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

try {
  process.loadEnvFile(new URL('.env', import.meta.url));
} catch {
  // No .env file: rely on real environment variables.
}

const API_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const SYSTEM_PROMPT =
  'You are a helpful, friendly AI assistant. Reply in the language the user writes in. Use Markdown when it helps.';

// Only these files are public, so .env can never be served.
const FILES = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req, limit = 200_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('Request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function isValidMessages(messages) {
  return (
    Array.isArray(messages) &&
    messages.length > 0 &&
    messages.every(
      (m) =>
        m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim(),
    )
  );
}

async function chat(req, res, fetchImpl) {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    return sendJson(res, 415, { error: 'Send JSON' });
  }
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { error: 'Invalid or too large request' });
  }
  if (!isValidMessages(body?.messages)) return sendJson(res, 400, { error: 'Invalid messages' });
  if (!process.env.NVIDIA_API_KEY) return sendJson(res, 500, { error: 'NVIDIA_API_KEY is not set in .env' });

  // Stop the upstream request if the browser disconnects or presses Stop.
  const abort = new AbortController();
  res.on('close', () => abort.abort());

  try {
    const upstream = await fetchImpl(API_URL, {
      method: 'POST',
      signal: abort.signal,
      headers: {
        Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b',
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...body.messages.slice(-20)],
        max_tokens: 4096,
        temperature: 0.6,
        stream: true,
        chat_template_kwargs: { enable_thinking: Boolean(body.thinking) },
      }),
    });

    if (!upstream.ok) {
      console.error('NVIDIA API error', upstream.status, await upstream.text());
      return sendJson(res, 502, { error: `NVIDIA API error (${upstream.status})` });
    }

    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    for await (const chunk of upstream.body) res.write(chunk);
    res.end();
  } catch (error) {
    if (abort.signal.aborted) return;
    console.error(error);
    if (res.headersSent) res.end();
    else sendJson(res, 502, { error: 'Could not reach NVIDIA API' });
  }
}

export function createApp(fetchImpl = fetch) {
  return createServer(async (req, res) => {
    const path = req.url.split('?')[0];
    if (req.method === 'POST' && path === '/api/chat') return chat(req, res, fetchImpl);

    const file = req.method === 'GET' && Object.hasOwn(FILES, path) && FILES[path];
    if (!file) return sendJson(res, 404, { error: 'Not found' });
    const content = await readFile(new URL(`public/${file[0]}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` });
    res.end(content);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, '127.0.0.1', () => console.log(`Chatbot running at http://localhost:${port}`));
}
