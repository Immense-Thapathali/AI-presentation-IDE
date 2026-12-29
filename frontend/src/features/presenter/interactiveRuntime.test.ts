import { describe, expect, it, vi } from 'vitest'
import {
  buildInteractiveSrcDoc,
  interactiveRenderer,
  interactiveParameterDeclarations,
  interactiveParameterValues,
  parseInteractiveCamera,
  updateInteractiveParameterValues,
} from './interactiveRuntime'

vi.mock('./threeSources', () => ({
  threeModuleSource: 'var THREE = { Scene: function Scene() {} };',
}))

describe('interactive runtime preparation', () => {
  it('passes validated typed defaults and allows omitted declarations', () => {
    expect(
      interactiveParameterValues(
        JSON.stringify({
          parameters: {
            amplitude: { type: 'number', default: 2, min: 0, max: 5 },
            enabled: { type: 'boolean', default: true },
            color: {
              type: 'select',
              default: 'blue',
              options: ['blue', 'green'],
            },
          },
        }),
      ),
    ).toEqual({ amplitude: 2, enabled: true, color: 'blue' })
    expect(interactiveParameterValues(JSON.stringify({}))).toEqual({})
  })

  it.each([
    [
      'unsafe names',
      { parameters: { constructor: { type: 'boolean', default: true } } },
    ],
    [
      'out-of-range defaults',
      {
        parameters: {
          amplitude: { type: 'number', default: 8, min: 0, max: 5 },
        },
      },
    ],
    [
      'invalid select defaults',
      {
        parameters: {
          color: { type: 'select', default: 'red', options: ['blue'] },
        },
      },
    ],
  ])('rejects %s', (_case, metadata) => {
    expect(() => interactiveParameterValues(JSON.stringify(metadata))).toThrow()
  })

  it('updates only declared parameters and enforces their limits', () => {
    const declarations = interactiveParameterDeclarations(
      JSON.stringify({
        parameters: {
          amplitude: { type: 'number', default: 1, min: 0, max: 5 },
          enabled: { type: 'boolean', default: false },
        },
      }),
    )
    expect(
      updateInteractiveParameterValues(
        declarations,
        interactiveParameterValues(
          JSON.stringify({
            parameters: {
              amplitude: { type: 'number', default: 1, min: 0, max: 5 },
              enabled: { type: 'boolean', default: false },
            },
          }),
        ),
        { amplitude: 3, enabled: true },
      ),
    ).toEqual({ amplitude: 3, enabled: true })
    expect(() =>
      updateInteractiveParameterValues(
        declarations,
        { amplitude: 1 },
        {
          amplitude: 8,
        },
      ),
    ).toThrow(/Invalid value/)
    expect(() =>
      updateInteractiveParameterValues(
        declarations,
        { amplitude: 1 },
        {
          unrelated: 2,
        },
      ),
    ).toThrow(/Unknown/)
  })

  it('defaults to Canvas, validates WebGL metadata, and parses bounded camera state', () => {
    expect(interactiveRenderer(JSON.stringify({ type: 'interactive' }))).toBe(
      'canvas',
    )
    expect(
      interactiveRenderer(
        JSON.stringify({ type: 'interactive', renderer: 'webgl' }),
      ),
    ).toBe('webgl')
    expect(() =>
      interactiveRenderer(JSON.stringify({ renderer: 'remote' })),
    ).toThrow(/renderer/)
    expect(() =>
      interactiveRenderer(JSON.stringify({ renderer: null })),
    ).toThrow(/renderer/)
    expect(
      parseInteractiveCamera({
        position: [1, 2, 3],
        target: [0, 0, 0],
      }),
    ).toEqual({ position: [1, 2, 3], target: [0, 0, 0] })
    expect(
      parseInteractiveCamera({
        position: [Number.NaN, 2, 3],
        target: [0, 0, 0],
      }),
    ).toBeNull()
  })

  it('escapes slide source and blocks network capabilities in the iframe CSP', async () => {
    const srcDoc = await buildInteractiveSrcDoc(
      'const payload = "</script><img>";',
    )
    expect(srcDoc).toContain("connect-src 'none'")
    expect(srcDoc).toContain('worker-src blob:')
    expect(srcDoc).toContain('\\u003c/script>')
    expect(srcDoc).toContain('transferControlToOffscreen')
    expect(srcDoc).not.toContain('allow-same-origin')
  })

  it('loads WebGL through local blob modules and pauses hidden animation frames', async () => {
    const srcDoc = await buildInteractiveSrcDoc(
      'const scene = new THREE.Scene();',
      'webgl',
    )
    expect(srcDoc).toContain("script-src 'unsafe-inline' blob:")
    expect(srcDoc).toContain('var THREE = { Scene: function Scene() {} };')
    expect(srcDoc).toContain("renderer === 'webgl' ? threeModuleSource : ''")
    expect(srcDoc).toContain("new Worker(workerUrl, { type: 'classic' })")
    expect(srcDoc).toContain("type: 'visibility'")
    expect(srcDoc).toContain("type: 'interactive-camera'")
    expect(srcDoc).toContain('new IntersectionObserver')
    expect(srcDoc).not.toContain('allow-same-origin')
  })
})
