import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from '../../ui'

export function PresenterDialog({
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
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (open && !node.open) node.showModal()
    if (!open && node.open) node.close()
  }, [open])

  return (
    <dialog
      className="presenter-dialog surface-dialog"
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="presenter-dialog-heading">
        <h2 id={titleId}>{title}</h2>
        <Button size="small" tone="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {children}
    </dialog>
  )
}
