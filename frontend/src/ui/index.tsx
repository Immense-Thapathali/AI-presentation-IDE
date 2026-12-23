import {
  useId,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'primary' | 'secondary' | 'danger'
  size?: 'small' | 'medium'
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
export function IconButton({ label, children, ...props }: IconButtonProps) {
  return (
    <button
      className="icon-button"
      type="button"
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  )
}

export function Tabs({
  items,
  value,
  onChange,
  label = 'Sections',
}: {
  items: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
  label?: string
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((item) => (
        <button
          role="tab"
          aria-selected={value === item.value}
          type="button"
          key={item.value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export function Tooltip({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <span className="tooltip-wrap" aria-describedby={id}>
      {children}
      <span className="tooltip" role="tooltip" id={id}>
        {label}
      </span>
    </span>
  )
}

export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  if (!open) return null
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="dialog-heading">
          <h2>{title}</h2>
          <Button onClick={onClose}>Close</Button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Menu({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <details className="menu">
      <summary>{label}</summary>
      <div className="menu-items">{children}</div>
    </details>
  )
}

export function Toast({ message }: { message: string }) {
  return (
    <div className="toast" role="status">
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
}: {
  title: string
  detail: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  )
}

export function SplitPane({
  left,
  middle,
  right,
}: {
  left: ReactNode
  middle: ReactNode
  right?: ReactNode
}) {
  return (
    <Group
      className="resizable-workspace"
      orientation="horizontal"
      defaultLayout={
        right === undefined
          ? { slides: 20, editor: 80 }
          : { slides: 20, editor: 44, inspector: 36 }
      }
    >
      <Panel id="slides" minSize="16%" className="resizable-panel">
        {left}
      </Panel>
      <Separator
        className="resize-separator"
        aria-label="Resize slides panel"
      />
      <Panel id="editor" minSize="35%" className="resizable-panel">
        {middle}
      </Panel>
      {right !== undefined && (
        <>
          <Separator
            className="resize-separator"
            aria-label="Resize preview panel"
          />
          <Panel id="inspector" minSize="20%" className="resizable-panel">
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
