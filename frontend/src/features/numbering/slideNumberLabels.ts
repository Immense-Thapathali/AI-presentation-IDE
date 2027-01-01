import {
  DEFAULT_SLIDE_NUMBERS,
  slideNumbers,
  type SlideNumberPosition,
  type SlideNumberSettings,
} from '../../../../backend/src/core/slide-numbers'
import { api, type Project } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'

export interface SlideNumberLabel {
  text: string
  position: SlideNumberPosition
}

export function saveSlideNumbers(slideNumbers: SlideNumberSettings) {
  void useWorkspaceStore.getState().run(async () => {
    const project = await api.updateProjectSettings({ slideNumbers })
    useWorkspaceStore.setState({ project })
  })
}

export function toggleSlideNumbers(project: Project) {
  const settings =
    project.manifest.settings.slideNumbers ?? DEFAULT_SLIDE_NUMBERS
  saveSlideNumbers({ ...settings, enabled: !settings.enabled })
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
