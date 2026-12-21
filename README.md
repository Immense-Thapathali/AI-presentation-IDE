# Present Studio 0.3 — local-first presentation IDE

This repository contains the Present Studio presentation IDE, its local filesystem bridge, MCP inspection server, project validator, and a five-slide starter deck.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173.

## Useful commands

- `npm run validate` — validate the starter deck.
- `npm run mcp` — start the read-only MCP server for external coding agents.
- `npm run build` — type-check and build the app.

See `CHANGELOG.md` and `engine/README.md` for details. Known limitations are documented in this README and the project docs.