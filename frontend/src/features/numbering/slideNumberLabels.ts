import {
  slideNumbers,
  type SlideNumberPosition,
} from '../../../../backend/src/core/slide-numbers'
import type { Project } from '../../api'

export interface SlideNumberLabel {
  text: string
  position: SlideNumberPosition
}

/** The labels the deck shows, by slide id; empty when numbering is off. */
export function slideNumberLabels(
  project: Project | null,
): Map<string, SlideNumberLabel> {
  const settings = project?.manifest.settings.slideNumbers
  if (!project || !settings) return new Map()
  const order = project.slides.map(({ id }) => id)
  return new Map(
    [...slideNumbers(order, settings)].map(([id, number]) => [
      id,
      { text: String(number), position: settings.position },
    ]),
  )
}
