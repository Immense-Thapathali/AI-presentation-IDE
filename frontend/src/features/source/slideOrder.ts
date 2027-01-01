import type { Project, SlideId } from '../../api'

type Deck = Pick<Project, 'slides' | 'manifest'>

/** The current order, in the form the reorder request takes. */
export function deckOrder(project: Deck) {
  return {
    slides: project.slides.map((slide) => slide.id),
    sections: project.manifest.sections?.length
      ? project.manifest.sections.map(({ id, slides }) => ({
          id,
          slides: [...slides],
        }))
      : undefined,
  }
}

/** The order after moving `ids`, kept together, next to `targetId`. */
export function placedOrder(
  project: Deck,
  ids: SlideId[],
  targetId: SlideId,
  where: 'before' | 'after',
) {
  const order = deckOrder(project)
  if (ids.includes(targetId)) return null
  const moving = order.slides.filter((id) => ids.includes(id))
  if (!moving.length) return null
  const insert = (list: SlideId[]) => {
    const rest = list.filter((id) => !ids.includes(id))
    const at = rest.indexOf(targetId)
    if (at >= 0) rest.splice(where === 'before' ? at : at + 1, 0, ...moving)
    return rest
  }
  const sections = order.sections?.map((section) => ({
    id: section.id,
    slides: insert(section.slides),
  }))
  const sectioned = new Set(sections?.flatMap((section) => section.slides))
  const loose = insert(order.slides).filter((id) => !sectioned.has(id))
  return {
    slides: [
      ...loose,
      ...(sections?.flatMap((section) => section.slides) ?? []),
    ],
    sections,
  }
}

/**
 * The order after moving several slides one step, or null when the leading one
 * cannot move.
 */
export function movedTogether(project: Deck, ids: SlideId[], delta: -1 | 1) {
  const moving = project.slides
    .map((slide) => slide.id)
    .filter((id) => ids.includes(id))
  if (delta > 0) moving.reverse()
  let deck = project
  let order = null
  for (const id of moving) {
    const next = movedOrder(deck, id, delta)
    if (!next) return null
    order = next
    const byId = new Map(deck.slides.map((slide) => [slide.id, slide]))
    deck = {
      slides: next.slides.flatMap((slide) => byId.get(slide) ?? []),
      manifest: {
        ...deck.manifest,
        sections: deck.manifest.sections?.map((section, index) => ({
          ...section,
          slides: next.sections![index].slides,
        })),
      },
    }
  }
  return order
}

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
