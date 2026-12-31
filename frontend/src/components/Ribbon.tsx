import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode } from 'react'
import { useId } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Code,
  Columns2,
  Eye,
  type LucideIcon,
} from 'lucide-react'
import type { ViewPreset } from '../features/commands/types'
import { Button, IconButton, Tooltip } from '../ui'

export interface RibbonTab {
  id: string
  label: string
  panel: () => ReactNode
}

/** The File button, the tab strip, trailing actions and the active tab's panel. */
export function Ribbon({
  tabs,
  active,
  onActiveChange,
  collapsed,
  onCollapsedChange,
  onFile,
  actions,
}: {
  tabs: readonly RibbonTab[]
  active: string
  onActiveChange: (id: string) => void
  collapsed: boolean
  onCollapsedChange: (collapsed: boolean) => void
  onFile: () => void
  actions: ReactNode
}) {
  const id = useId()
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0]

  const onTabKey = (event: KeyboardEvent, index: number) => {
    const next = {
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onActiveChange(tabs[next].id)
    document.getElementById(`${id}-tab-${tabs[next].id}`)?.focus()
  }

  return (
    <div className="ribbon" data-collapsed={collapsed || undefined}>
      <div className="ribbon-strip">
        <button
          type="button"
          className="ribbon-file"
          aria-haspopup="dialog"
          onClick={onFile}
        >
          File
        </button>
        <div className="ribbon-tabs" role="tablist" aria-label="Ribbon">
          {tabs.map((tab, index) => (
            <button
              key={tab.id}
              id={`${id}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={tab === current}
              aria-controls={
                tab === current && !collapsed ? `${id}-panel` : undefined
              }
              tabIndex={tab === current ? 0 : -1}
              onClick={() => {
                onActiveChange(tab.id)
                if (collapsed) onCollapsedChange(false)
              }}
              onDoubleClick={() => onCollapsedChange(!collapsed)}
              onKeyDown={(event) => onTabKey(event, index)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="ribbon-actions">
          {actions}
          <Tooltip
            label={`${collapsed ? 'Expand' : 'Collapse'} the ribbon (Ctrl+F1)`}
            side="bottom"
            align="end"
          >
            {(description) => (
              <IconButton
                label={collapsed ? 'Expand ribbon' : 'Collapse ribbon'}
                title=""
                aria-expanded={!collapsed}
                onClick={() => onCollapsedChange(!collapsed)}
                {...description}
              >
                {collapsed ? (
                  <ChevronDown size={15} aria-hidden="true" />
                ) : (
                  <ChevronUp size={15} aria-hidden="true" />
                )}
              </IconButton>
            )}
          </Tooltip>
        </div>
      </div>
      {!collapsed && (
        <div
          id={`${id}-panel`}
          className="ribbon-panel"
          role="tabpanel"
          aria-labelledby={`${id}-tab-${current.id}`}
        >
          {current.panel()}
        </div>
      )}
    </div>
  )
}

export function RibbonGroup({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="ribbon-group" role="group" aria-label={label}>
      <div className="ribbon-tiles">{children}</div>
      <span className="ribbon-group-label" aria-hidden="true">
        {label}
      </span>
    </div>
  )
}

/** Up to three small buttons, stacked beside the large ones. */
export function RibbonStack({
  compact = false,
  children,
}: {
  /** Drops the captions first when the window is narrow. */
  compact?: boolean
  children: ReactNode
}) {
  return (
    <div className="ribbon-stack" data-compact={compact || undefined}>
      {children}
    </div>
  )
}

interface RibbonButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visible caption; `name` overrides it for assistive technology. */
  label: string
  name?: string
  tip: string
  icon: LucideIcon
  size?: 'large' | 'small'
}

export function RibbonButton({
  label,
  name = label,
  tip,
  icon: Icon,
  size = 'small',
  ...props
}: RibbonButtonProps) {
  return (
    <Tooltip label={tip} side="bottom">
      {(description) => (
        <Button
          tone="ghost"
          className={`ribbon-button ribbon-button-${size}`}
          aria-label={name}
          {...props}
          {...description}
        >
          <Icon
            size={size === 'large' ? 22 : 15}
            strokeWidth={size === 'large' ? 1.5 : 1.75}
            aria-hidden="true"
          />
          <span className="ribbon-button-label">{label}</span>
        </Button>
      )}
    </Tooltip>
  )
}

const viewOptions = [
  { value: 'split', name: 'Split', Icon: Columns2 },
  { value: 'code', name: 'Source', Icon: Code },
  { value: 'preview', name: 'Slide', Icon: Eye },
] as const

/** Icon-only view switcher for the status bar. */
export function ViewSwitch({
  value,
  onChange,
}: {
  value: ViewPreset
  onChange: (value: ViewPreset) => void
}) {
  return (
    <div className="view-switch" role="radiogroup" aria-label="View preset">
      {viewOptions.map(({ value: option, name, Icon }) => (
        <label key={option} className="view-option" title={name}>
          <input
            type="radio"
            name="view-preset"
            aria-label={name}
            checked={value === option}
            onChange={() => onChange(option)}
          />
          <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
        </label>
      ))}
    </div>
  )
}
