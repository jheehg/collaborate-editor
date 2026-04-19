import { useEffect } from 'react'
import type { WebsocketProvider } from 'y-websocket'
import type { UserIdentity } from '../user/useUser.js'

export function useAwareness(provider: WebsocketProvider | null, user: UserIdentity | null) {
  useEffect(() => {
    if (!provider || !user) return
    provider.awareness.setLocalStateField('user', {
      id: user.id,
      name: user.name,
      color: user.color,
    })
    return () => {
      provider.awareness.setLocalStateField('user', null)
    }
  }, [provider, user?.id, user?.name, user?.color])
}
