import react from '@vitejs/plugin-react'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { build as viteBuild, defineConfig, loadEnv } from 'vite'

const require = createRequire(import.meta.url)
const threeModulePath = resolve(
  dirname(require.resolve('three')),
  'three.module.js',
)
const virtualThreeBundleId = 'virtual:kernova-three-worker-bundle'
const resolvedThreeBundleId = `\0${virtualThreeBundleId}`
let threeWorkerBundle: Promise<string> | undefined

async function bundleThreeForWorker() {
  const result = await viteBuild({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: {
        entry: threeModulePath,
        name: 'THREE',
        formats: ['iife'],
        fileName: 'three-worker-bundle',
      },
      minify: true,
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) =>
    'output' in item ? item.output : [],
  )
  const bundle = outputs.find((output) => output.type === 'chunk')
  if (!bundle)
    throw new Error('Vite did not produce the local Three.js bundle.')
  return bundle.code
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const apiTarget =
    process.env.VITE_API_PROXY_TARGET ??
    env.VITE_API_PROXY_TARGET ??
    'http://127.0.0.1:4317'

  return {
    plugins: [
      react(),
      {
        name: 'kernova-three-worker-bundle',
        resolveId(source) {
          return source === virtualThreeBundleId ? resolvedThreeBundleId : null
        },
        async load(id) {
          if (id !== resolvedThreeBundleId) return null
          threeWorkerBundle ??= bundleThreeForWorker()
          return `export default ${JSON.stringify(await threeWorkerBundle)}`
        },
      },
    ],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
        '/artifacts': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
