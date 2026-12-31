import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Dialog } from '../ui'

export interface BackstageAction {
  id: string
  label: string
  detail: string
  icon: LucideIcon
  disabled?: boolean
  run: () => void
}

/** Full-window File view: file actions, presentation facts and recent files. */
export function Backstage({
  open,
  onClose,
  title,
  path,
  facts,
  actions,
  recent,
  onOpenRecent,
}: {
  open: boolean
  onClose: () => void
  title: string
  path?: string | null
  facts: { label: string; value: ReactNode }[]
  actions: BackstageAction[]
  recent: string[]
  onOpenRecent: (path: string) => void
}) {
  // Closing first hands focus back to the File button, so whatever the action
  // opens returns there too.
  const leave = (run: () => void) => {
    onClose()
    run()
  }
  return (
    <Dialog open={open} title="File" onClose={onClose} className="backstage">
      <div className="backstage-layout">
        <ul className="backstage-actions" aria-label="File actions">
          {actions.map(({ id, label, detail, icon: Icon, disabled, run }) => (
            <li key={id}>
              <button
                type="button"
                disabled={disabled}
                aria-label={label}
                aria-describedby={`backstage-${id}`}
                onClick={() => leave(run)}
              >
                <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
                <span>
                  <strong>{label}</strong>
                  <small id={`backstage-${id}`}>{detail}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="backstage-info">
          <h3>{title}</h3>
          {path && <p className="backstage-path">{path}</p>}
          <dl>
            {facts.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {recent.length > 0 && (
            <>
              <h4>Recent</h4>
              <ul className="backstage-recent" aria-label="Recent projects">
                {recent.map((item) => (
                  <li key={item}>
                    <button
                      type="button"
                      onClick={() => leave(() => onOpenRecent(item))}
                    >
                      <strong>
                        {item.split(/[\\/]/).filter(Boolean).at(-1) ?? item}
                      </strong>
                      <small>{item}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
