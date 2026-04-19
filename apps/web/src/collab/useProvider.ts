import { useEffect, useState } from 'react'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { WS_BASE } from '../lib/env.js'

export function useProvider(docId: string, doc: Y.Doc): WebsocketProvider | null {
  const [provider, setProvider] = useState<WebsocketProvider | null>(null)

  useEffect(() => {
    const p = new WebsocketProvider(`${WS_BASE}/yjs`, docId, doc, { connect: true })
    setProvider(p)
    return () => {
      p.destroy()
      setProvider(null)
    }
  }, [docId, doc])

  return provider
}
