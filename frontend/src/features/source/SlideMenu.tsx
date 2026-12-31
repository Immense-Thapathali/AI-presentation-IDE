import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export interface SlideMenuItem {
  label: string
  hint?: string
  disabled?: boolean
  /** Draws a divider above the item. */
  divided?: boolean
  run: () => void | Promise<void>
}

/** Right-click menu at a pointer position. Arrow keys move, Escape closes. */
export function SlideMenu({
  label,
  x,
  y,
  items,
  onSelect,
  onClose,
}: {
  label: string
  x: number
  y: number
  items: SlideMenuItem[]
  onSelect: (item: SlideMenuItem) => void
  onClose: (restoreFocus: boolean) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useLayoutEffect(() => {
    const menu = ref.current
    if (!menu) return
    const { width, height } = menu.getBoundingClientRect()
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`
    menu.querySelector<HTMLElement>('[role="menuitem"]:enabled')?.focus()
  }, [x, y])

  useEffect(() => {
    const outside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) close.current(false)
    }
    const dismiss = () => close.current(false)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', outside, { passive: true })
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', outside)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [])

  return createPortal(
    <div
      ref={ref}
      className="slide-menu"
      role="menu"
      aria-label={label}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape' || event.key === 'Tab') {
          event.preventDefault()
          onClose(true)
          return
        }
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            '[role="menuitem"]:enabled',
          ),
        )
        const at = buttons.indexOf(document.activeElement as HTMLElement)
        const next = {
          ArrowDown: (at + 1) % buttons.length,
          ArrowUp: (at - 1 + buttons.length) % buttons.length,
          Home: 0,
          End: buttons.length - 1,
        }[event.key]
        if (next === undefined) return
        event.preventDefault()
        buttons[next]?.focus()
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          disabled={item.disabled}
          data-divided={item.divided || undefined}
          onClick={() => {
            onClose(true)
            onSelect(item)
          }}
        >
          <span>{item.label}</span>
          {item.hint && <small aria-hidden="true">{item.hint}</small>}
        </button>
      ))}
    </div>,
    document.body,
  )
}
