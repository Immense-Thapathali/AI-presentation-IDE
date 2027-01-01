import type { ReactNode } from 'react'
import { SLIDE_LAYOUTS } from '../../../../backend/src/engines/layouts'
import type { SlideLayout } from '../../api'

const heading = <rect className="strong" x="8" y="7" width="52" height="6" />
const lines = (x: number, y: number, width: number) =>
  [0, 1, 2].map((row) => (
    <rect key={row} x={x} y={y + row * 9} width={width} height="3" />
  ))
const picture = (x: number, y: number, width: number, height: number) => (
  <>
    <rect className="frame" x={x} y={y} width={width} height={height} />
    <path
      className="frame"
      d={`M${x} ${y + height}l${width * 0.35} ${-height * 0.5}l${width * 0.25} ${height * 0.3}l${width * 0.15} ${-height * 0.2}l${width * 0.25} ${height * 0.4}`}
    />
  </>
)

// Schematic wireframes; the built slide follows the deck's theme.
const layouts: Record<SlideLayout, { label: string; preview: ReactNode }> = {
  blank: { label: 'Blank', preview: null },
  title: {
    label: 'Title',
    preview: (
      <>
        <rect className="strong" x="16" y="19" width="64" height="8" />
        <rect x="28" y="33" width="40" height="3" />
      </>
    ),
  },
  'title-content': {
    label: 'Title and content',
    preview: (
      <>
        {heading}
        {lines(8, 21, 72)}
      </>
    ),
  },
  'two-column': {
    label: 'Two columns',
    preview: (
      <>
        {heading}
        {lines(8, 21, 36)}
        {lines(52, 21, 36)}
      </>
    ),
  },
  section: {
    label: 'Section divider',
    preview: (
      <>
        <rect className="strong" x="22" y="23" width="52" height="7" />
        <rect x="22" y="34" width="52" height="1" />
      </>
    ),
  },
  'image-text': {
    label: 'Image and text',
    preview: (
      <>
        {heading}
        {picture(8, 19, 36, 27)}
        {lines(52, 23, 36)}
      </>
    ),
  },
  'full-image': { label: 'Full image', preview: picture(6, 5, 84, 44) },
  equation: {
    label: 'Equation',
    preview: (
      <>
        {heading}
        <text x="48" y="38" textAnchor="middle">
          E = mc²
        </text>
      </>
    ),
  },
  code: {
    label: 'Code',
    preview: (
      <>
        {heading}
        <rect className="frame" x="8" y="19" width="80" height="27" />
        <text x="14" y="35">
          {'print(…)'}
        </text>
      </>
    ),
  },
  figure: {
    label: 'Figure with caption',
    preview: (
      <>
        {heading}
        {picture(22, 18, 52, 24)}
        <rect x="30" y="46" width="36" height="3" />
      </>
    ),
  },
  theorem: {
    label: 'Theorem',
    preview: (
      <>
        {heading}
        <rect className="frame" x="8" y="19" width="80" height="27" />
        <rect className="strong" x="14" y="25" width="24" height="4" />
        <rect x="14" y="34" width="66" height="3" />
      </>
    ),
  },
}

/** Radio cards, so a form reads the choice from its `layout` field. */
export function SlideLayoutGallery({
  legend = 'Layout',
  initial = 'title-content',
  omit = [],
  autoFocus = false,
}: {
  legend?: string
  initial?: SlideLayout
  omit?: SlideLayout[]
  autoFocus?: boolean
}) {
  return (
    <fieldset className="layout-gallery">
      <legend>{legend}</legend>
      {SLIDE_LAYOUTS.filter((layout) => !omit.includes(layout)).map(
        (layout) => (
          <label key={layout} className="layout-card">
            <input
              type="radio"
              name="layout"
              value={layout}
              defaultChecked={layout === initial}
              data-dialog-initial-focus={
                (autoFocus && layout === initial) || undefined
              }
            />
            <svg viewBox="0 0 96 54" aria-hidden="true">
              {layouts[layout].preview}
            </svg>
            <span>{layouts[layout].label}</span>
          </label>
        ),
      )}
    </fieldset>
  )
}
