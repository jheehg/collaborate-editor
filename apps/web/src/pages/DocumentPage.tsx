import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useUser } from '../user/useUser.js'
import NamePrompt from '../user/NamePrompt.js'
import { useYDoc } from '../collab/useYDoc.js'
import { useProvider } from '../collab/useProvider.js'
import { useAwareness } from '../collab/useAwareness.js'
import Editor from '../editor/Editor.js'

export default function DocumentPage() {
  const { docId } = useParams<{ docId: string }>()
  const { user, save } = useUser()
  const [connected, setConnected] = useState(false)
  const [notFound, setNotFound] = useState(false)

  const doc = useYDoc()
  const provider = useProvider(docId!, doc)
  useAwareness(provider, user)

  useEffect(() => {
    if (!provider) return
    const onStatus = ({ status }: { status: string }) => setConnected(status === 'connected')
    const onClose = (e: CloseEvent | null) => {
      if (e?.code === 1008) setNotFound(true)
    }
    provider.on('status', onStatus)
    provider.on('connection-close', onClose)
    return () => {
      provider.off('status', onStatus)
      provider.off('connection-close', onClose)
    }
  }, [provider])

  if (!user) return <NamePrompt onSubmit={save} />
  if (notFound) return <main><h1>문서를 찾을 수 없습니다.</h1></main>

  return (
    <main>
      <header style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h1 style={{ margin: 0 }}>문서 {docId}</h1>
        <span style={{ fontSize: 12, color: connected ? 'green' : 'orange' }}>
          {connected ? '● 연결됨' : '● 연결 중…'}
        </span>
        <span style={{ marginLeft: 'auto', color: user.color }}>{user.name}</span>
      </header>
      {provider && <Editor ydoc={doc} awareness={provider.awareness} user={user} docId={docId!} />}
    </main>
  )
}
