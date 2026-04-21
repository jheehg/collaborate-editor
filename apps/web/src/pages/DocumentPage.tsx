import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { useYDoc } from '../collab/useYDoc.js'
import { useProvider } from '../collab/useProvider.js'
import { useAwareness } from '../collab/useAwareness.js'
import Editor from '../editor/Editor.js'

export default function DocumentPage() {
  const { docId } = useParams<{ docId: string }>()
  const { user } = useAuth()
  const [connected, setConnected] = useState(false)
  const [notFound, setNotFound] = useState(false)

  const doc = useYDoc()
  const provider = useProvider(docId!, doc)
  useAwareness(provider, user ? { id: user.id, name: user.displayName, color: user.color } : null)

  useEffect(() => {
    if (!provider) return
    const onStatus = ({ status }: { status: string }) => setConnected(status === 'connected')
    const onClose = (e: CloseEvent | null) => {
      if (e?.code === 1008) setNotFound(true)
    }
    provider.on('status', onStatus)
    provider.on('connection-close', onClose as any)
    return () => {
      provider.off('status', onStatus)
      provider.off('connection-close', onClose as any)
    }
  }, [provider])

  if (notFound) {
    return (
      <main>
        <h1>문서를 찾을 수 없습니다.</h1>
      </main>
    )
  }

  return (
    <main>
      <header style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h1 style={{ margin: 0 }}>문서 {docId}</h1>
        <span style={{ fontSize: 12, color: connected ? 'green' : 'orange' }}>
          {connected ? '● 연결됨' : '● 연결 중…'}
        </span>
        <span style={{ marginLeft: 'auto', color: user?.color }}>{user?.displayName}</span>
      </header>
      {provider && user && (
        <Editor
          ydoc={doc}
          awareness={provider.awareness}
          user={{ name: user.displayName, color: user.color }}
          docId={docId!}
        />
      )}
    </main>
  )
}
