import type { Health, Project } from './types'

const mockHealth: Health = {
  builderMode: 'mock',
  tools: {
    latex: { found: false, version: null, path: null },
    python: { found: false, version: null, path: null },
    manim: { found: false, version: null, path: null },
    ffmpeg: { found: false, version: null, path: null },
  },
}

const mockProject: Project = {
  manifest: {
    version: 1,
    title: 'Electromagnetic Induction',
    author: 'STEM Lecturer',
    slides: ['001-title', '002-magnetic-flux', '003-faradays-law'],
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
    },
  },
  slides: [
    { id: '001-title', type: 'text', title: 'Electromagnetic Induction', depth: 'core', status: 'ready', pageCount: 1, verified: null },
    { id: '002-magnetic-flux', type: 'text', title: 'Magnetic Flux', depth: 'core', status: 'stale', pageCount: 3, verified: null },
    { id: '003-faradays-law', type: 'video', title: "Faraday's Law", depth: 'deep-dive', status: 'never-built', pageCount: null, verified: false },
  ],
}

export const api = {
  async health(): Promise<Health> {
    return Promise.resolve(mockHealth)
  },
  async project(): Promise<Project> {
    return Promise.resolve(mockProject)
  },
}
