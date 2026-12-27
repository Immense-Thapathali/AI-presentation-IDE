#!/usr/bin/env node
// Maintainer tool: regenerates toolchain/typst-packages.lock.json from the pinned
// typst/packages commit. Setup never resolves versions itself; it only downloads
// the exact files listed here and verifies every SHA-256.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pins from '../toolchain/versions.json' with { type: 'json' };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { commit, repository, packages } = pins.typst.packages;
const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
const headers = { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };

async function json(url) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

function excluded(relativePath, patterns) {
  return patterns.some((pattern) => {
    const clean = pattern.replace(/^\//, '').replace(/\/?\*?$/, '');
    return relativePath === clean || relativePath.startsWith(`${clean}/`);
  });
}

const locked = [];
for (const { name, version } of packages) {
  const base = `packages/preview/${name}/${version}`;
  const tree = await json(`https://api.github.com/repos/${repository}/git/trees/${commit}:${base}?recursive=1`);
  if (tree.truncated) throw new Error(`${name} tree listing is truncated.`);
  const rawBase = `https://raw.githubusercontent.com/${repository}/${commit}/${base}`;
  const manifestText = await (await fetch(`${rawBase}/typst.toml`)).text();
  const exclude = [...manifestText.matchAll(/^exclude\s*=\s*\[([^\]]*)\]/gm)]
    .flatMap((match) => [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]));
  const files = [];
  for (const entry of tree.tree) {
    if (entry.type !== 'blob' || excluded(entry.path, exclude)) continue;
    const response = await fetch(`${rawBase}/${entry.path}`);
    if (!response.ok) throw new Error(`${name}/${entry.path}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    files.push({ path: entry.path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  locked.push({ namespace: 'preview', name, version, files });
  console.log(`${name}@${version}: ${files.length} files`);
}

await writeFile(
  path.join(root, 'toolchain', 'typst-packages.lock.json'),
  `${JSON.stringify({ lockVersion: 1, compiler: pins.typst.version, repository, commit, packages: locked }, null, 2)}\n`,
);
