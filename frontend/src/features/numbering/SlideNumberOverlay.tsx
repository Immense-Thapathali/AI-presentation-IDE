import { SLIDE_NUMBER_STYLE } from '../../../../backend/src/core/slide-numbers'
import type { SlideNumberLabel } from './slideNumberLabels'
import './numbering.css'

// A 16:9 slide in PDF points, matching the exported page.
const WIDTH = 453.54
const HEIGHT = 255.12
const ANCHORS = {
  left: { x: WIDTH * SLIDE_NUMBER_STYLE.inset, textAnchor: 'start' },
  center: { x: WIDTH / 2, textAnchor: 'middle' },
  right: { x: WIDTH * (1 - SLIDE_NUMBER_STYLE.inset), textAnchor: 'end' },
} as const

/** Fills its positioned 16:9 parent and places the number as the export does. */
export function SlideNumberOverlay({ label }: { label: SlideNumberLabel }) {
  const channel = Math.round(SLIDE_NUMBER_STYLE.gray * 255)
  return (
    <svg
      className="slide-number-overlay"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-label={`Slide number ${label.text}`}
      role="img"
    >
      <text
        {...ANCHORS[label.position]}
        y={HEIGHT * (1 - SLIDE_NUMBER_STYLE.baseline)}
        fontSize={HEIGHT * SLIDE_NUMBER_STYLE.fontSize}
        fill={`rgb(${channel} ${channel} ${channel})`}
      >
        {label.text}
      </text>
    </svg>
  )
}
