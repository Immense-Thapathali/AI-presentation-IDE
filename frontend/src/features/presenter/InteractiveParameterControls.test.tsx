import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { InteractiveParameterControls } from './InteractiveParameterControls'

describe('interactive parameter controls', () => {
  it('creates bounded number, boolean, and select controls', () => {
    const onChange = vi.fn()
    render(
      <InteractiveParameterControls
        declarations={{
          amplitude: { type: 'number', default: 1, min: 0, max: 4 },
          enabled: { type: 'boolean', default: true },
          color: {
            type: 'select',
            default: 'blue',
            options: ['blue', 'green'],
          },
        }}
        values={{ amplitude: 1, enabled: true, color: 'blue' }}
        onChange={onChange}
      />,
    )

    const amplitude = screen.getByRole('slider', { name: 'amplitude' })
    expect(amplitude).toHaveAttribute('min', '0')
    expect(amplitude).toHaveAttribute('max', '4')
    fireEvent.change(amplitude, { target: { value: '2.5' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'enabled' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'color' }), {
      target: { value: 'green' },
    })

    expect(onChange).toHaveBeenNthCalledWith(1, 'amplitude', 2.5)
    expect(onChange).toHaveBeenNthCalledWith(2, 'enabled', false)
    expect(onChange).toHaveBeenNthCalledWith(3, 'color', 'green')
  })
})
