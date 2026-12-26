import { useEffect, useRef } from 'react'
import type { ViewState } from './model'
import { openChannel, type SessionMessage } from './session'

export function usePresenterChannel(id: string, state: ViewState) {
  const channelRef = useRef<BroadcastChannel | null>(null)
  const latest = useRef<ViewState | null>(null)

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
