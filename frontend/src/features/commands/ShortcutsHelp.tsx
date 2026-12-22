import { Dialog, DialogHeader } from './Dialog'
import type { ShortcutEntry } from './types'

export function ShortcutsHelp({
  shortcuts,
  onClose,
}: {
  shortcuts: ShortcutEntry[]
  onClose: () => void
}) {
  const groups = [...new Set(shortcuts.map((s) => s.group))]
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <DialogHeader title="Keyboard shortcuts" onClose={onClose} />
      <div className="cmd-body">
        {groups.map((g) => (
          <section key={g}>
            <h3 className="cmd-group-title">{g}</h3>
            <dl className="cmd-shortcuts">
              {shortcuts
                .filter((s) => s.group === g)
                .map((s) => (
                  <div key={s.label}>
                    <dt>{s.label}</dt>
                    <dd>
                      <kbd>{s.keys}</kbd>
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
