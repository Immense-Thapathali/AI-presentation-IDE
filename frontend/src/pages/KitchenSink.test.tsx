import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { KitchenSink } from './KitchenSink'

describe('KitchenSink', () => {
  it('renders the primitive catalogue in dark and paper themes', () => {
    render(<KitchenSink />)
    expect(
      screen.getByRole('heading', { name: 'graphite theme' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'paper theme' }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Open dialog' })).toHaveLength(
      2,
    )
    expect(screen.getAllByLabelText(/slide title/)).toHaveLength(2)
  })
})
