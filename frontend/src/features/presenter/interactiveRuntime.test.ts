import { describe, expect, it } from 'vitest'
import {
  buildInteractiveSrcDoc,
  interactiveParameterValues,
} from './interactiveRuntime'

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

  it('escapes slide source and blocks network capabilities in the iframe CSP', () => {
    const srcDoc = buildInteractiveSrcDoc('const payload = "</script><img>";')
    expect(srcDoc).toContain("connect-src 'none'")
    expect(srcDoc).toContain('worker-src blob:')
    expect(srcDoc).toContain('\\u003c/script>')
    expect(srcDoc).toContain('transferControlToOffscreen')
    expect(srcDoc).not.toContain('allow-same-origin')
  })
})
