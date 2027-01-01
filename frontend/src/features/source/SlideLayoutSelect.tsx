import { useId } from 'react'
import { SLIDE_LAYOUTS } from '../../../../backend/src/engines/layouts'
import type { SlideLayout } from '../../api'

const labels: Record<SlideLayout, string> = {
  'title-content': 'Title and content',
  'two-column': 'Two-column',
  figure: 'Figure with caption',
  equation: 'Equation',
  theorem: 'Theorem',
  code: 'Code',
  section: 'Section',
}

export function SlideLayoutSelect({
  blank = false,
  label = blank ? 'Layout' : 'Snippet',
}: {
  blank?: boolean
  label?: string
}) {
  const id = useId()
  return (
    <div className="source-form-field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        name="layout"
        data-dialog-initial-focus={!blank || undefined}
      >
        {blank && <option value="">Blank</option>}
        {SLIDE_LAYOUTS.map((layout) => (
          <option key={layout} value={layout}>
            {labels[layout]}
          </option>
        ))}
      </select>
    </div>
  )
}
