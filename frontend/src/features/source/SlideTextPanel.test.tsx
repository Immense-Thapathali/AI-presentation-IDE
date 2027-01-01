// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { SlideTextPanel } from './SlideTextPanel'
import { flushTextEdits, hasTextDraft, queueTextEdit } from './textEdits'

afterEach(cleanup)

let source: string
let show: (next: string) => void

function open(initial: string) {
  source = initial
  const panel = () => (
    <SlideTextPanel
      engine="typst"
      source={source}
      title="T"
      onRewrite={(rewrite) =>
        queueTextEdit(async () => {
          show(rewrite(source))
          return true
        })
      }
      onEditSource={() => {}}
      onError={() => {}}
    />
  )
  const { rerender } = render(panel())
  show = (next) => {
    source = next
    rerender(panel())
  }
}

const bullet = (number: number) =>
  screen.getByRole('textbox', { name: `Bullet ${number}` })
const type = (number: number, value: string) => {
  act(() => bullet(number).focus())
  fireEvent.change(bullet(number), { target: { value } })
}

it('saves typing to the text it started from after rows move', async () => {
  open('- One\n- Two\n- Three')
  type(2, 'Two edited')
  act(() => show('- Zero\n- One\n- Two\n- Three'))
  await act(flushTextEdits)
  expect(source).toBe('- Zero\n- One\n- Two edited\n- Three')
  expect(bullet(2)).toHaveProperty('value', 'One')
})

it('keeps typing when its text was changed somewhere else', async () => {
  open('- One\n- Two')
  type(1, 'Mine')
  act(() => show('- Theirs\n- Two'))
  await act(flushTextEdits)
  expect(source).toBe('- Theirs\n- Two')
  expect(bullet(1)).toHaveProperty('value', 'Mine')
  expect(hasTextDraft()).toBe(true)
  fireEvent.keyDown(bullet(1), { key: 'Escape' })
  expect(bullet(1)).toHaveProperty('value', 'Theirs')
  expect(hasTextDraft()).toBe(false)
})

it('removes a cleared bullet without touching the next one', async () => {
  open('- One\n- Two\n- Three')
  type(1, '')
  fireEvent.blur(bullet(1))
  fireEvent.click(screen.getByRole('button', { name: 'Remove bullet 1' }))
  await act(flushTextEdits)
  expect(source).toBe('- Two\n- Three')
  expect(bullet(1)).toHaveProperty('value', 'Two')
  expect(hasTextDraft()).toBe(false)
})

it('has no draft left right after a flush', async () => {
  open('- One\n- Two')
  type(2, 'Two x ')
  let left = true
  await act(async () => {
    await flushTextEdits()
    left = hasTextDraft()
  })
  expect(left).toBe(false)
  expect(source).toBe('- One\n- Two x')
})
