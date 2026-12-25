# Paper OS frontend

This package is the React 18 + strict TypeScript + Vite interface for Paper OS,
a source-authored text/LaTeX slide output workspace. The main stage displays
built slide output without browser PDF-reader chrome; source editing remains a
separate, explicit action rather than a canvas editor.

## Local development

```sh
npm install
VITE_API_MODE=mock npm run dev
npm run build
npm test
npm run test:e2e
```

Set `VITE_API_MODE=live` (the default) to use the backend contract. Vite proxies
`/api` to `http://127.0.0.1:4317`; change this with
`VITE_API_PROXY_TARGET`. For a deployed frontend, set `VITE_API_BASE_URL` to the
backend origin or serve the frontend behind an `/api` reverse proxy. The welcome
screen can open a project path, the demo fixture, or create a project. Recent
project paths and theme preference are UI preferences; source and project
content are never written to browser storage.

Generate TypeScript contract declarations with `npm run types:generate`.
