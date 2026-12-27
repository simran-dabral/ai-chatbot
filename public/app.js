const $ = (id) => document.getElementById(id);
const form = $('form');
const input = $('input');
const send = $('send');
const list = $('messages');
const scroller = $('scroller');

const STORAGE_KEY = 'nemotron-chat';
let history = load();
let controller = null; // set while a reply is streaming

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
const toHtml = (text) => DOMPurify.sanitize(marked.parse(text));

function addBubble(role, text = '') {
  $('welcome').hidden = true;
  const row = document.createElement('div');
  row.className = role === 'user' ? 'flex justify-end' : 'flex';
  const bubble = document.createElement('div');
  if (role === 'user') {
    bubble.className = 'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-lime-400 px-4 py-2 text-zinc-950';
    bubble.textContent = text;
  } else {
    bubble.className = 'markdown min-w-0 max-w-full rounded-2xl bg-zinc-900 px-4 py-3';
    bubble.innerHTML = toHtml(text);
  }
  row.append(bubble);
  list.append(row);
  scroller.scrollTop = scroller.scrollHeight;
  return bubble;
}

// Reads the server-sent event stream and calls onDelta for every piece of the reply.
async function readStream(body, onDelta) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop(); // keep the unfinished line
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      const delta = JSON.parse(data).choices?.[0]?.delta;
      if (delta) onDelta(delta);
    }
  }
}

async function ask(text) {
  history.push({ role: 'user', content: text });
  addBubble('user', text);
  const bubble = addBubble('assistant');
  bubble.textContent = 'Thinking…';
  controller = new AbortController();
  send.textContent = 'Stop';
  let answer = '';

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ messages: history, thinking: $('thinking').checked }),
    });
    if (!response.ok) throw new Error((await response.json()).error);

    await readStream(response.body, (delta) => {
      if (!delta.content) return; // reasoning tokens are not shown
      const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
      answer += delta.content;
      bubble.innerHTML = toHtml(answer);
      if (atBottom) scroller.scrollTop = scroller.scrollHeight;
    });
    if (!answer) bubble.textContent = 'No reply received. Please try again.';
  } catch (error) {
    if (error.name !== 'AbortError') bubble.textContent = `⚠️ ${error.message}`;
    else if (!answer) bubble.textContent = 'Stopped.';
  } finally {
    // Keep history as complete question/answer pairs.
    if (answer) history.push({ role: 'assistant', content: answer });
    else history.pop();
    save();
    controller = null;
    send.textContent = 'Send';
  }
}

// Images are not saved in history: they are too large for localStorage.
async function draw(prompt) {
  addBubble('user', prompt);
  const bubble = addBubble('assistant');
  bubble.textContent = 'Creating image…';
  controller = new AbortController();
  send.textContent = 'Stop';

  try {
    const response = await fetch('/api/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ prompt }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);

    const picture = new Image();
    picture.src = data.image;
    picture.alt = prompt;
    picture.className = 'max-w-full rounded-lg';
    picture.onload = () => (scroller.scrollTop = scroller.scrollHeight);
    const download = document.createElement('a');
    download.href = data.image;
    download.download = data.image.startsWith('data:image/png') ? 'image.png' : 'image.jpg';
    download.textContent = 'Download';
    bubble.replaceChildren(picture, download);
  } catch (error) {
    bubble.textContent = error.name === 'AbortError' ? 'Stopped.' : `⚠️ ${error.message}`;
  } finally {
    controller = null;
    send.textContent = 'Send';
  }
}

function submit(text) {
  if (controller || !text.trim()) return;
  input.value = '';
  input.style.height = 'auto';
  if ($('image-mode').checked) draw(text.trim());
  else ask(text.trim());
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (controller) controller.abort();
  else submit(input.value);
});

input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    submit(input.value);
  }
});

input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight}px`;
});

$('image-mode').addEventListener('change', (event) => {
  input.placeholder = event.target.checked ? 'Describe the image you want...' : 'Type a message...';
});

$('new-chat').addEventListener('click', () => {
  if (controller) return;
  history = [];
  save();
  list.innerHTML = '';
  $('welcome').hidden = false;
});

document.querySelectorAll('.suggestion').forEach((button) =>
  button.addEventListener('click', () => submit(button.textContent)),
);

history.forEach((message) => addBubble(message.role, message.content));
