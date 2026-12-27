# AI Chatbot (NVIDIA Nemotron)

A streaming chatbot built with HTML, Tailwind CSS, vanilla JavaScript and a small Node.js server.

## Features
- Replies stream in live, with a Stop button
- Markdown and code blocks (sanitised)
- Chat history saved in the browser
- Optional deep-thinking mode
- Image generation with FLUX (images are not saved in chat history)
- Works on mobile and desktop

## Run locally
Needs Node.js 20.12 or newer. There are no packages to install.

1. Copy `.env.example` to `.env`
2. Add your key from [build.nvidia.com](https://build.nvidia.com) as `NVIDIA_API_KEY`
3. Run `npm start`
4. Open http://localhost:3000

Run tests with `npm test`.

## Known issue: image generation
As of December 2026, NVIDIA's hosted FLUX endpoints can return \`CONTENT_FILTERED\` even for harmless prompts. The app then shows an error instead of a black image. To try another model, set \`NVIDIA_IMAGE_MODEL\` in \`.env\`.

## Why is there a server?
The API key must stay secret, and the NVIDIA API does not allow direct browser calls. `server.js` keeps the key and forwards chat requests. Because of this, the app cannot run on GitHub Pages.
