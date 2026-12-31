import type { Project, SlideId } from '../../api'

type Deck = Pick<Project, 'slides' | 'manifest'>

/**
 * The deck order after moving a slide one step, or null when it cannot move.
 * Ungrouped slides come first. Stepping past the edge of a group moves the
 * slide into the neighbouring one, even when that group is empty.
 */
export function movedOrder(project: Deck, id: SlideId, delta: -1 | 1) {
  const ids = project.slides.map((slide) => slide.id)
  const sections = project.manifest.sections ?? []
  const sectioned = new Set(sections.flatMap((section) => section.slides))
  const groups = [
    ids.filter((slide) => !sectioned.has(slide)),
    ...sections.map((section) =>
      ids.filter((slide) => section.slides.includes(slide)),
    ),
  ]
  const group = groups.findIndex((slides) => slides.includes(id))
  if (group < 0) return null
  const at = groups[group].indexOf(id)
  const to = at + delta
  const crosses = to < 0 || to >= groups[group].length
  if (crosses && !groups[group + delta]) return null
  groups[group].splice(at, 1)
  if (!crosses) groups[group].splice(to, 0, id)
  else if (delta < 0) groups[group - 1].push(id)
  else groups[group + 1].unshift(id)
  return {
    slides: groups.flat(),
    sections: sections.length
      ? sections.map((section, index) => ({
          id: section.id,
          slides: groups[index + 1],
        }))
      : undefined,
  }
}
