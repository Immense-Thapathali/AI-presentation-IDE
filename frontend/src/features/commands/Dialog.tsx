import {
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { X } from 'lucide-react'
import { IconButton } from '../../ui'
import './commands.css'

const FOCUSABLE =
  'a[href],button:not(:disabled),input:not([type="hidden"]):not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])'

interface DialogProps {
  title: string
  label?: string
  onClose: () => void
  children: ReactNode
  className?: string
  initialFocus?: string
  align?: 'center' | 'top'
}

export function Dialog({
  title,
  onClose,
  children,
  className = '',
  initialFocus,
  align = 'center',
}: DialogProps) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const el = ref.current
    const target =
      (initialFocus && el?.querySelector<HTMLElement>(initialFocus)) ||
      el?.querySelector<HTMLElement>(FOCUSABLE) ||
      el
    target?.focus()
    return () => {
      if (previous?.isConnected) previous.focus()
    }
  }, [initialFocus])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const items = Array.from(
      ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
    ).filter((item) => item.tabIndex >= 0 && !item.closest('[hidden], [inert]'))
    if (items.length === 0) {
      e.preventDefault()
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div
      className={`cmd-scrim cmd-scrim-${align}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`cmd-dialog surface-dialog ${className}`}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}

export function DialogHeader({
  title,
  onClose,
}: {
  title: string
  onClose: () => void
}) {
  return (
    <header className="surface-dialog-heading">
      <h2>{title}</h2>
      <IconButton label="Close" title="Close (Esc)" onClick={onClose}>
        <X size={16} aria-hidden="true" />
      </IconButton>
    </header>
  )
}
