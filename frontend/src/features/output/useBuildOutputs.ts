import { useEffect, useState } from 'react'
import { api, type Job, type Project, type SlideSummary } from '../../api'
import { resolveBuildOutput, type BuildCheck } from './artifacts'

type Candidate = Pick<SlideSummary, 'id' | 'type' | 'status'>

const noOutputs: ReadonlyMap<string, BuildCheck> = new Map()
const maxChecks = 4

export function useBuildOutputs(
  // Manifest identity changes on project reloads, not individual status events.
  manifest: Project['manifest'] | null,
  slides: readonly SlideSummary[],
  jobs: readonly Job[],
) {
  const candidates = slides
    .filter(({ status }) => status !== 'never-built')
    .map(({ id, type, status }): Candidate => ({ id, type, status }))
  const ids = new Set(candidates.map(({ id }) => id))
  const query = JSON.stringify(candidates)
  // Status and job completion invalidate the lookup; neither proves an output exists.
  const revision = JSON.stringify(
    jobs.flatMap(({ id, kind, slideId, status }) =>
      status !== 'queued' &&
      status !== 'running' &&
      (kind === 'build-all' ||
        (kind !== 'export-pdf' && slideId !== null && ids.has(slideId)))
        ? [[id, status]]
        : [],
    ),
  )
  const [result, setResult] = useState<{
    manifest: Project['manifest']
    query: string
    revision: string
    outputs: ReadonlyMap<string, BuildCheck>
  } | null>(null)

  useEffect(() => {
    if (!manifest || query === '[]') return
    const requests = JSON.parse(query) as Candidate[]
    const outputs = new Map<string, BuildCheck>()
    let current = true
    let index = 0
    const checkNext = async () => {
      while (current && index < requests.length) {
        const { id, type } = requests[index++]
        try {
          outputs.set(id, resolveBuildOutput(type, await api.buildMetadata(id)))
        } catch {
          outputs.set(id, 'unavailable')
        }
      }
    }
    void Promise.resolve().then(async () => {
      await Promise.all(
        Array.from({ length: Math.min(maxChecks, requests.length) }, checkNext),
      )
      if (current) setResult({ manifest, query, revision, outputs })
    })
    return () => {
      current = false
    }
  }, [manifest, query, revision])

  if (
    result &&
    result.manifest === manifest &&
    result.query === query &&
    result.revision === revision
  ) {
    return { checking: false, outputs: result.outputs }
  }
  return {
    checking: manifest !== null && candidates.length > 0,
    outputs: noOutputs,
  }
}
