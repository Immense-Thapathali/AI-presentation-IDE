import { expect, it } from 'vitest'
import { restoreLineEndings, toLf } from './lineEndings'

it.each([
  ['LF', 'a\nb\n'],
  ['CRLF', 'a\r\nb\r\n'],
  ['mixed', 'a\r\nb\nc\r\nd'],
])('restores an unedited %s file exactly', (_, original) => {
  expect(restoreLineEndings(toLf(original), original)).toBe(original)
})

it('uses the endings of the file for edited lines', () => {
  expect(restoreLineEndings('a\nnew\nb\n', 'a\r\nb\r\n')).toBe(
    'a\r\nnew\r\nb\r\n',
  )
  expect(restoreLineEndings('a\nb\nnew\nd\ne', 'a\nb\r\nc\r\nd\ne')).toBe(
    'a\nb\r\nnew\r\nd\ne',
  )
  expect(restoreLineEndings('a\nd', 'a\nb\r\nc\r\nd')).toBe('a\nd')
})
