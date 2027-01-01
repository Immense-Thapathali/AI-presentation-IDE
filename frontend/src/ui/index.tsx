import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { ChevronDown, Inbox, Info, X } from 'lucide-react'
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  type Layout,
} from 'react-resizable-panels'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'small' | 'medium' | 'large'
}
export function Button({
  children,
  className = '',
  tone = 'secondary',
  size = 'medium',
  ...props
}: ButtonProps) {
  return (
    <button
      className={`button button-${tone} button-${size} ${className}`}
      type="button"
      {...props}
    >
      {children}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
}
export function IconButton({
  label,
  children,
  className = '',
  ...props
}: IconButtonProps) {
  return (
    <button
      className={`icon-button ${className}`}
      type="button"
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  )
}

export function Tabs<Value extends string>({
  items,
  value,
  onChange,
  label = 'Sections',
  children,
  panelClassName,
  panelStyle,
  focusPanel = false,
  variant = 'underline',
}: {
  variant?: 'underline' | 'segmented'
  items: readonly { value: Value; label: string }[]
  value: Value
  onChange: (value: Value) => void
  label?: string
  children: ReactNode
  panelClassName?: string
  panelStyle?: CSSProperties
  focusPanel?: boolean
}) {
  const id = useId()
  return (
    <>
      <div className={`tabs tabs-${variant}`} role="tablist" aria-label={label}>
        {items.map((item, index) => (
          <button
            id={`${id}-tab-${item.value}`}
            role="tab"
            aria-selected={value === item.value}
            aria-controls={`${id}-panel-${item.value}`}
            tabIndex={value === item.value ? 0 : -1}
            type="button"
            key={item.value}
            onClick={() => onChange(item.value)}
            onKeyDown={(event) => {
              let next: number
              switch (event.key) {
                case 'ArrowLeft':
                  next = (index - 1 + items.length) % items.length
                  break
                case 'ArrowRight':
                  next = (index + 1) % items.length
                  break
                case 'Home':
                  next = 0
                  break
                case 'End':
                  next = items.length - 1
                  break
                default:
                  return
              }
              event.preventDefault()
              onChange(items[next].value)
              document.getElementById(`${id}-tab-${items[next].value}`)?.focus()
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {items.map((item) => (
        <div
          id={`${id}-panel-${item.value}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${item.value}`}
          hidden={value !== item.value}
          tabIndex={value === item.value && focusPanel ? 0 : undefined}
          className={value === item.value ? panelClassName : undefined}
          style={value === item.value ? panelStyle : undefined}
          key={item.value}
        >
          {value === item.value ? children : undefined}
        </div>
      ))}
    </>
  )
}

export function Tooltip({
  label,
  children,
  side = 'top',
  align = 'center',
}: {
  label: string
  children: (props: { 'aria-describedby': string }) => ReactNode
  side?: 'top' | 'bottom'
  align?: 'center' | 'end'
}) {
  const id = useId()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const visible = (hovered || focused) && !dismissed

  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDismissed(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible])

  return (
    <span
      className="tooltip-wrap"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false)
        if (!focused) setDismissed(false)
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false)
        if (!hovered) setDismissed(false)
      }}
    >
      {children({ 'aria-describedby': id })}
      <span
        className="tooltip"
        role="tooltip"
        data-visible={visible || undefined}
        data-side={side}
        data-align={align}
        id={id}
      >
        {label}
      </span>
    </span>
  )
}

export function Dialog({
  open,
  title,
  onClose,
  className = '',
  children,
}: {
  open: boolean
  title: string
  className?: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return

    const opener = document.activeElement
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-dialog-initial-focus]')?.focus()

    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      className={`dialog surface-dialog ${className}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        const { left, right, top, bottom } =
          event.currentTarget.getBoundingClientRect()
        if (
          event.clientX < left ||
          event.clientX > right ||
          event.clientY < top ||
          event.clientY > bottom
        )
          onClose()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab' || event.defaultPrevented) return
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]',
          ),
        ).filter(
          (element) =>
            element.tabIndex >= 0 &&
            !element.matches(':disabled') &&
            // Tab reaches only the checked button of a radio group.
            !(
              element instanceof HTMLInputElement &&
              element.type === 'radio' &&
              !element.checked &&
              event.currentTarget.querySelector(
                `input[name="${CSS.escape(element.name)}"]:checked`,
              )
            ) &&
            !element.closest('[inert]') &&
            element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility === 'visible',
        )
        const first = items[0]
        const last = items.at(-1)
        const leaving = event.shiftKey ? first : last
        if (document.activeElement !== leaving) return
        event.preventDefault()
        const next = event.shiftKey ? last : first
        next?.focus()
      }}
    >
      {open && (
        <>
          <div className="surface-dialog-heading">
            <h2 id={titleId}>{title}</h2>
            <IconButton label="Close" title="Close (Esc)" onClick={onClose}>
              <X size={16} aria-hidden="true" />
            </IconButton>
          </div>
          <div className="surface-dialog-body">{children}</div>
        </>
      )}
    </dialog>
  )
}

export function Menu({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (event: Event) => {
      const menu = ref.current
      if (!menu?.open) return
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return
        menu.querySelector('summary')?.focus()
      } else if (menu.contains(event.target as Node)) return
      menu.open = false
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
    }
  }, [])
  return (
    <details className="menu" ref={ref}>
      <summary>
        {label}
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="menu-items">{children}</div>
    </details>
  )
}

export function Toast({ message }: { message: string }) {
  return (
    <div className="toast" role="status">
      <Info size={15} aria-hidden="true" />
      {message}
    </div>
  )
}
export function Badge({
  children,
  tone = 'muted',
}: {
  children: ReactNode
  tone?: string
}) {
  const glyphs: Record<string, string> = {
    recorded: '○',
    ready: '○',
    muted: '○',
    complete: '✓',
    verified: '●✓',
    available: '◐',
    building: '◐',
    stale: '◇',
    warning: '◇',
    incomplete: '◔',
    unknown: '?',
    failed: '×',
    danger: '×',
  }
  return (
    <span className={`badge badge-${tone}`}>
      <span className="status-glyph" aria-hidden="true">
        {glyphs[tone] ?? '○'}
      </span>
      <span>{children}</span>
    </span>
  )
}
export function BrandMark() {
  return (
    // Same shape as /favicon/favicon.svg, inline so it follows the app theme.
    <svg
      className="brand-mark"
      viewBox="0 0 32 32"
      aria-hidden="true"
      style={{ borderRadius: '19%', background: 'var(--accent-solid)' }}
    >
      <path
        fill="#fff"
        d="M8 0V32H12V0ZM23.848 0Q-5.848 16 23.848 32L33.95 32Q-4.45 16 33.95 0Z"
      />
    </svg>
  )
}
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>
}
export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />
}
export function Skeleton() {
  return <span className="skeleton" aria-hidden="true" />
}
export function EmptyState({
  title,
  detail,
  action,
  icon,
}: {
  title: string
  detail: string
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon" aria-hidden="true">
        {icon ?? <Inbox size={18} />}
      </span>
      <h3>{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  )
}

const paneStorage = {
  getItem(key: string) {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key: string, value: string) {
    try {
      localStorage.setItem(key, value)
    } catch {
      /* quota or privacy mode: the layout lasts until reload */
    }
  },
}
const noStorage = { getItem: () => null, setItem: () => {} }

/** The library only checks that saved values are finite numbers. */
function savedLayoutOr(fallback: Layout, saved: Layout | undefined): Layout {
  const ids = Object.keys(fallback)
  if (
    !saved ||
    Object.keys(saved).length !== ids.length ||
    !ids.every((id) => saved[id] > 0)
  )
    return fallback
  const total = ids.reduce((sum, id) => sum + saved[id], 0)
  return Math.abs(total - 100) < 1 ? saved : fallback
}

const twoPanes: Layout = { slides: 14, main: 86 }
const threePanes: Layout = { slides: 14, main: 50, side: 36 }
const inspectorPanes: Layout = { slides: 16, main: 64, side: 20 }

function defaultPanes(left: boolean, right: boolean, inspector: boolean) {
  const panes = !right ? twoPanes : inspector ? inspectorPanes : threePanes
  if (left) return panes
  if (!right) return { main: 100 }
  return { main: 100 - panes.side, side: panes.side }
}

export function SplitPane({
  left,
  middle,
  right,
  storageId,
  inspector = false,
}: {
  left?: ReactNode
  middle: ReactNode
  right?: ReactNode
  /** Remembers pane widths across reloads, separately per pane count. */
  storageId?: string
  /** The right pane is a narrow inspector rather than a source editor. */
  inspector?: boolean
}) {
  const fallback: Layout = defaultPanes(
    left !== undefined,
    right !== undefined,
    inspector,
  )
  const saved = useDefaultLayout({
    id: storageId ?? 'unsaved',
    panelIds: Object.keys(fallback),
    storage: storageId ? paneStorage : noStorage,
    // Fitting a narrow window must not replace the widths the user chose.
    onlySaveAfterUserInteractions: true,
  })
  return (
    <Group
      className="resizable-workspace"
      orientation="horizontal"
      defaultLayout={savedLayoutOr(fallback, saved.defaultLayout)}
      onLayoutChanged={saved.onLayoutChanged}
    >
      {left !== undefined && (
        <>
          <Panel id="slides" minSize={200} className="resizable-panel">
            {left}
          </Panel>
          <Separator
            className="resize-separator"
            aria-label="Resize slides panel"
          />
        </>
      )}
      <Panel id="main" minSize="35%" className="resizable-panel">
        {middle}
      </Panel>
      {right !== undefined && (
        <>
          <Separator
            className="resize-separator"
            aria-label={
              inspector ? 'Resize inspector panel' : 'Resize source panel'
            }
          />
          <Panel
            id="side"
            minSize={inspector ? 200 : '24%'}
            className="resizable-panel"
          >
            {right}
          </Panel>
        </>
      )}
    </Group>
  )
}

export function SplitPaneDemo() {
  const [active, setActive] = useState(false)
  return (
    <>
      <Button onClick={() => setActive(true)}>Open split pane demo</Button>
      {active && (
        <div className="split-demo">
          <SplitPane left="Left" middle="Middle" right="Right" />
        </div>
      )}
    </>
  )
}
