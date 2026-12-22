import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { KitchenSink } from './KitchenSink'

describe('KitchenSink', () => {
  it('renders the primitive catalogue in dark and light themes', () => {
    render(<KitchenSink />)
    expect(
      screen.getByRole('heading', { name: 'dark theme' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'light theme' }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Open dialog' })).toHaveLength(
      2,
    )
    expect(screen.getAllByLabelText(/slide title/)).toHaveLength(2)
  })
})
