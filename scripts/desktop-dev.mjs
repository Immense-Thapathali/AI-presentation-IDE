import { spawn } from 'node:child_process'
import { access, cp, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
)
const smokeTest = process.argv.includes('--smoke-test')
const npmCli = process.env.npm_execpath
if (!npmCli) {
  throw new Error('Run this launcher through npm so npm_execpath is available.')
}
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number)
if (nodeMajor < 22 || (nodeMajor === 22 && nodeMinor < 12)) {
  throw new Error(
    'Electron desktop development requires Node.js 22.12 or newer.',
  )
}

const require = createRequire(path.join(repoRoot, 'package.json'))
const frontendRequire = createRequire(
  path.join(repoRoot, 'frontend', 'package.json'),
)
const viteCli = path.resolve(
  path.dirname(frontendRequire.resolve('vite')),
  '../../bin/vite.js',
)
const electronBinary = require('electron')
const projectPath = path.join(
  os.homedir(),
  '.paper-os',
  'desktop-dev',
  'demo-lecture',
)
const maxwellProjectPath = path.join(
  os.homedir(),
  '.paper-os',
  'desktop-dev',
  'maxwell-equations',
)
const backendPort = '4318'
const frontendPort = '5174'
const backendUrl = `http://127.0.0.1:${backendPort}`
const frontendUrl = `http://127.0.0.1:${frontendPort}`
const children = new Set()
const childExits = new Map()
const childErrors = new Map()
let stopping = false
let stopPromise
let resolveSignal
const signalRequested = new Promise((resolve) => {
  resolveSignal = resolve
})

function start(command, args, env, cwd = repoRoot) {
  if (stopping) throw new Error('Desktop startup was interrupted.')
  const child = spawn(command, args, { cwd, env, stdio: 'inherit' })
  children.add(child)
  childExits.set(
    child,
    new Promise((resolve) => {
      child.once('error', (error) => {
        childErrors.set(child, error)
        children.delete(child)
        resolve({ child, error })
      })
      child.once('exit', (code, signal) => {
        children.delete(child)
        resolve({ child, code, signal })
      })
    }),
  )
  return child
}

function waitForExit(child) {
  return childExits.get(child)
}

function stopChildren(signal) {
  if (!stopPromise) {
    stopping = true
    stopPromise = (async () => {
      const activeChildren = [...children]
      for (const child of activeChildren) {
        if (child.exitCode === null && child.signalCode === null)
          child.kill(signal)
      }
      await Promise.all(activeChildren.map(waitForExit))
    })()
  }
  return stopPromise
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    resolveSignal(signal)
    void stopChildren(signal).catch((error) => {
      process.stderr.write(
        `${error instanceof Error ? error.message : 'Failed to stop desktop services.'}\n`,
      )
      process.exitCode = 1
    })
  })
}

async function runNpm(args) {
  const child = start(process.execPath, [npmCli, ...args], process.env)
  const outcome = await waitForExit(child)
  if (outcome.error) throw outcome.error
  if (outcome.code !== 0) {
    throw new Error(
      `npm ${args.join(' ')} failed (${outcome.signal ?? outcome.code}).`,
    )
  }
}

async function waitForService(child, url, name) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const childError = childErrors.get(child)
    if (childError) throw childError
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`The ${name} exited before becoming ready.`)
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5_000) })
      if (response.ok) return
    } catch {
      // The service is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`The ${name} did not become ready within 30 seconds.`)
}

try {
  await runNpm(['run', 'build', '--workspace', '@kernova-slides/backend'])
  await mkdir(path.dirname(projectPath), { recursive: true })
  try {
    await access(projectPath)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    await cp(path.join(repoRoot, 'fixtures', 'demo-lecture'), projectPath, {
      recursive: true,
    })
  }
  try {
    await access(maxwellProjectPath)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    await cp(
      path.join(repoRoot, 'fixtures', 'maxwell-equations'),
      maxwellProjectPath,
      { recursive: true },
    )
  }

  const backend = start(
    process.execPath,
    [
      path.join(repoRoot, 'backend', '.build', 'cli', 'main.js'),
      'serve',
      projectPath,
    ],
    {
      ...process.env,
      SLIDEFORGE_BUILDER: process.env.SLIDEFORGE_BUILDER || 'mock',
      SLIDEFORGE_HOST: '127.0.0.1',
      SLIDEFORGE_PORT: backendPort,
    },
  )
  await waitForService(backend, `${backendUrl}/api/health`, 'Kernova Slides backend')

  const frontend = start(
    process.execPath,
    [
      viteCli,
      '--host',
      '127.0.0.1',
      '--port',
      frontendPort,
      '--strictPort',
      '--bypass-lock',
    ],
    {
      ...process.env,
      VITE_API_MODE: 'live',
      VITE_API_PROXY_TARGET: backendUrl,
      VITE_DEMO_PROJECT_PATH: projectPath,
      VITE_DEMO_MAXWELL_PROJECT_PATH: maxwellProjectPath,
    },
    path.join(repoRoot, 'frontend'),
  )
  await waitForService(frontend, frontendUrl, 'Kernova Slides frontend')

  const electron = start(
    electronBinary,
    [
      path.join(repoRoot, 'desktop', 'main.mjs'),
      ...(smokeTest ? ['--smoke-test'] : []),
    ],
    { ...process.env, PAPER_OS_DESKTOP_URL: frontendUrl },
  )
  const outcome = await Promise.race([signalRequested, waitForExit(electron)])
  await stopChildren(typeof outcome === 'string' ? outcome : 'SIGTERM')
  if (typeof outcome === 'string') {
    process.exitCode = outcome === 'SIGINT' ? 130 : 143
  } else {
    process.exitCode = outcome.error ? 1 : (outcome.code ?? 1)
  }
} catch (error) {
  if (!stopping) throw error
  process.exitCode = 130
} finally {
  await stopChildren('SIGTERM')
}
