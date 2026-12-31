import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Code, Columns2, Eye, type LucideIcon } from 'lucide-react'
import type { ViewPreset } from '../features/commands/types'
import { Button, Tooltip } from '../ui'

export function RibbonGroup({
  label,
  className = '',
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={`ribbon-group ${className}`}
      role="group"
      aria-label={label}
    >
      <div className="ribbon-tiles">{children}</div>
      <span className="ribbon-group-label" aria-hidden="true">
        {label}
      </span>
    </div>
  )
}

interface RibbonButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visible caption; `name` overrides it for assistive technology. */
  label: string
  name?: string
  tip: string
  icon: LucideIcon
  primary?: boolean
}

export function RibbonButton({
  label,
  name = label,
  tip,
  icon: Icon,
  primary = false,
  className = '',
  ...props
}: RibbonButtonProps) {
  return (
    <Tooltip label={tip} side="bottom">
      {(description) => (
        <Button
          tone={primary ? 'primary' : 'ghost'}
          className={`ribbon-tile ${className}`}
          aria-label={name}
          {...props}
          {...description}
        >
          <Icon
            size={20}
            strokeWidth={1.6}
            fill={primary ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
          <span className="ribbon-tile-label">{label}</span>
        </Button>
      )}
    </Tooltip>
  )
}

const viewOptions = [
  { value: 'split', label: 'Split', name: 'Split', Icon: Columns2 },
  { value: 'code', label: 'Code', name: 'Code only', Icon: Code },
  { value: 'preview', label: 'Preview', name: 'Preview only', Icon: Eye },
] as const

export function ViewSwitch({
  value,
  onChange,
}: {
  value: ViewPreset
  onChange: (value: ViewPreset) => void
}) {
  return (
    <div className="ribbon-group">
      <div
        className="ribbon-tiles view-switch"
        role="radiogroup"
        aria-label="View preset"
      >
        {viewOptions.map(({ value: option, label, name, Icon }) => (
          <Tooltip key={option} label={name} side="bottom">
            {(description) => (
              <label className="ribbon-tile view-option">
                <input
                  type="radio"
                  name="view-preset"
                  aria-label={name}
                  checked={value === option}
                  onChange={() => onChange(option)}
                  {...description}
                />
                <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
                <span className="ribbon-tile-label" aria-hidden="true">
                  {label}
                </span>
              </label>
            )}
          </Tooltip>
        ))}
      </div>
      <span className="ribbon-group-label" aria-hidden="true">
        View
      </span>
    </div>
  )
}
