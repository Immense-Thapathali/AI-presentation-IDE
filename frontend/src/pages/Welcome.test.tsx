import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Welcome } from './Welcome'

describe('Welcome', () => {
  it('offers open, demo, create, and recent-project states', () => {
    localStorage.clear()
    render(<Welcome />)
    expect(
      screen.getByRole('button', { name: 'Open project' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Open demo project/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Create project' }),
    ).toBeInTheDocument()
    expect(screen.getByText('No recent projects')).toBeInTheDocument()
  })
})
