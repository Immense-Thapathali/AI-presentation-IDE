import { expect, it } from 'vitest'
import type { Project } from '../../api'
import { movedOrder } from './slideOrder'

const deck = (
  slides: string[],
  sections: Array<{ id: string; slides: string[] }> = [],
) =>
  ({
    slides: slides.map((id) => ({ id })),
    manifest: { sections },
  }) as unknown as Project

it('moves a slide one step in a deck without sections', () => {
  expect(movedOrder(deck(['a', 'b']), 'a', 1)?.slides).toEqual(['b', 'a'])
  expect(movedOrder(deck(['a', 'b']), 'a', -1)).toBeNull()
  expect(movedOrder(deck(['a', 'b']), 'b', 1)).toBeNull()
})

it('steps into a neighbouring group, including an empty one', () => {
  const start = deck(['a', 'b'], [{ id: 's', slides: [] }])
  expect(movedOrder(start, 'b', 1)).toEqual({
    slides: ['a', 'b'],
    sections: [{ id: 's', slides: ['b'] }],
  })
  const only = deck(['a'], [{ id: 's', slides: ['a'] }])
  expect(movedOrder(only, 'a', -1)?.sections).toEqual([{ id: 's', slides: [] }])
  expect(movedOrder(only, 'a', 1)).toBeNull()
})
