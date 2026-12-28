#!/usr/bin/env node
// Installs the pinned Typst compiler and the hash-locked Typst packages used by
// Kernova Slides Typst decks into <toolchain>/typst. Idempotent: a verified install
// is left untouched. Packages are vendored so builds never touch the network.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { toolchainRoot, versions, windows } from './toolchain-platform.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lockPath = path.join(repositoryRoot, 'toolchain', 'typst-packages.lock.json');

export async function installTypst({ root = toolchainRoot, offline = false } = {}) {
  const typstRoot = path.join(root, 'typst');
  const executable = path.join(typstRoot, 'bin', windows ? 'typst.exe' : 'typst');
  const packageRoot = path.join(typstRoot, 'packages');
  const manifestPath = path.join(typstRoot, 'manifest.json');
  const lockText = await readFile(lockPath, 'utf8');
  const lock = JSON.parse(lockText);
  const lockSha256 = sha256(Buffer.from(lockText));
  if (lock.compiler !== versions.typst.version) {
    throw new Error(`typst-packages.lock.json targets Typst ${lock.compiler}, expected ${versions.typst.version}.`);
  }

  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (manifest.version === versions.typst.version && manifest.lockSha256 === lockSha256) {
      await verifyTypst(executable, packageRoot, lock);
      console.log(`Typst ${versions.typst.version} and ${lock.packages.length} locked packages are installed and verified.`);
      return;
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn(`Existing Typst install is incomplete: ${error.message}`);
  }
  if (offline) throw new Error('Typst is missing or broken; setup needs network access to repair it.');

  await mkdir(typstRoot, { recursive: true });
  const staging = await mkdtemp(path.join(typstRoot, '.staging-'));
  try {
    const archive = path.join(staging, path.basename(new URL(versions.typst.url).pathname));
    await download(versions.typst.url, archive, versions.typst.sha256, `Typst ${versions.typst.version}`);
    const extract = path.join(staging, 'extract');
    await mkdir(extract);
    await run('tar', ['-xf', archive, '-C', extract]);
    const folder = path.basename(archive).replace(/\.(tar\.xz|zip)$/, '');
    await mkdir(path.dirname(executable), { recursive: true });
    await copyFile(path.join(extract, folder, windows ? 'typst.exe' : 'typst'), `${executable}.new`);
    if (!windows) await chmod(`${executable}.new`, 0o755);
    await rename(`${executable}.new`, executable);

    const stagedPackages = path.join(staging, 'packages');
    for (const item of lock.packages) {
      const rawBase = `https://raw.githubusercontent.com/${lock.repository}/${lock.commit}/packages/${item.namespace}/${item.name}/${item.version}`;
      for (const file of item.files) {
        const target = safeJoin(stagedPackages, item.namespace, item.name, item.version, file.path);
        await mkdir(path.dirname(target), { recursive: true });
        await download(`${rawBase}/${file.path}`, target, file.sha256, `${item.name}/${file.path}`, true);
      }
      console.log(`Vendored ${item.name}@${item.version} (${item.files.length} files).`);
    }
    await rm(packageRoot, { recursive: true, force: true });
    await rename(stagedPackages, packageRoot);
    await writeFile(path.join(typstRoot, 'packages.lock.json'), lockText);
    await verifyTypst(executable, packageRoot, lock);
    await writeFile(manifestPath, `${JSON.stringify({
      schemaVersion: 1,
      version: versions.typst.version,
      executable,
      packagePath: packageRoot,
      lockSha256,
      packages: lock.packages.map(({ namespace, name, version }) => ({ namespace, name, version })),
      installedAt: new Date().toISOString(),
    }, null, 2)}\n`);
    console.log(`Typst ${versions.typst.version} installed: ${typstRoot}`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function verifyTypst(executable, packageRoot, lock) {
  await access(executable);
  const output = await run(executable, ['--version']);
  if (!new RegExp(`\\b${versions.typst.version.replace(/\./g, '\\.')}\\b`).test(output)) {
    throw new Error(`Typst version mismatch: ${output.trim()}`);
  }
  for (const item of lock.packages) {
    for (const file of item.files) {
      const target = safeJoin(packageRoot, item.namespace, item.name, item.version, file.path);
      if ((await hashFile(target)) !== file.sha256) throw new Error(`${item.name}/${file.path} hash mismatch.`);
    }
  }
}

function safeJoin(base, ...parts) {
  const target = path.resolve(base, ...parts);
  if (!target.startsWith(`${path.resolve(base)}${path.sep}`)) throw new Error(`Unsafe package path: ${parts.join('/')}`);
  return target;
}

async function download(url, destination, expected, name, quiet = false) {
  const retryable = new Set([408, 429, 500, 502, 503, 504]);
  let response;
  for (let attempt = 0; attempt < 5; attempt++) {
    response = undefined;
    try {
      response = await fetch(url, { redirect: 'follow' });
    } catch (error) {
      if (attempt === 4) throw error;
    }
    if (response?.ok && response.body) break;
    if (response && (!retryable.has(response.status) || attempt === 4)) {
      throw new Error(`Could not download ${name} (${response.status}).`);
    }
    await response?.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
  if (!response?.ok || !response.body) {
    throw new Error(`Could not download ${name} (${response?.status ?? 'network error'}).`);
  }
  const part = `${destination}.part`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
  const actual = await hashFile(part);
  if (actual !== expected) {
    await rm(part, { force: true });
    throw new Error(`${name} SHA-256 mismatch: expected ${expected}, got ${actual}.`);
  }
  await rename(part, destination);
  if (!quiet) console.log(`Downloaded and verified ${name}.`);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function hashFile(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

function run(executable, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve(output) : reject(new Error(`${executable} ${args.join(' ')} failed (${code}): ${output.trim()}`)));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await installTypst({ offline: process.argv.includes('--offline') });
}
