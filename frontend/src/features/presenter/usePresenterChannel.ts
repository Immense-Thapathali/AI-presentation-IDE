import { useEffect, useRef } from 'react'
import type { ViewState } from './model'
import { openChannel, type SessionMessage } from './session'

export function usePresenterChannel(
  id: string,
  state: ViewState,
  onInteractiveParameters: (slideId: string, values: unknown) => void,
  onInteractiveCamera: (slideId: string, camera: unknown) => void,
  onMove: (direction: -1 | 1, repeat: boolean) => void,
) {
  const channelRef = useRef<BroadcastChannel | null>(null)
  const latest = useRef<ViewState | null>(null)
  const updateParameters = useRef(onInteractiveParameters)
  const updateCamera = useRef(onInteractiveCamera)
  const moveShow = useRef(onMove)

  useEffect(() => {
    moveShow.current = onMove
  }, [onMove])

  useEffect(() => {
    updateParameters.current = onInteractiveParameters
  }, [onInteractiveParameters])

  useEffect(() => {
    updateCamera.current = onInteractiveCamera
  }, [onInteractiveCamera])

  useEffect(() => {
    const channel = openChannel(id)
    if (!channel) return
    channelRef.current = channel
    const publish = () => {
      if (latest.current) {
        channel.postMessage({
          type: 'state',
          state: latest.current,
        } satisfies SessionMessage)
      }
    }
    const handleRequest = (event: MessageEvent<SessionMessage>) => {
      if (event.data?.type === 'request') publish()
      else if (
        event.data?.type === 'move' &&
        (event.data.direction === 1 || event.data.direction === -1)
      ) {
        moveShow.current(event.data.direction, event.data.repeat === true)
      } else if (
        event.data?.type === 'interactive-parameters' &&
        typeof event.data.slideId === 'string'
      ) {
        updateParameters.current(event.data.slideId, event.data.values)
      } else if (
        event.data?.type === 'interactive-camera' &&
        typeof event.data.slideId === 'string'
      ) {
        updateCamera.current(event.data.slideId, event.data.camera)
      }
    }
    const end = () =>
      channel.postMessage({ type: 'ended' } satisfies SessionMessage)
    channel.addEventListener('message', handleRequest)
    window.addEventListener('pagehide', end)
    window.addEventListener('pageshow', publish)
    return () => {
      channelRef.current = null
      channel.removeEventListener('message', handleRequest)
      window.removeEventListener('pagehide', end)
      window.removeEventListener('pageshow', publish)
      queueMicrotask(() => {
        if (!channelRef.current) end()
        channel.close()
      })
    }
  }, [id])

  useEffect(() => {
    latest.current = state
    channelRef.current?.postMessage({
      type: 'state',
      state,
    } satisfies SessionMessage)
  }, [state])
}
