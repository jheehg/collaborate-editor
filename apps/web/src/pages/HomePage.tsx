import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUser } from '../user/useUser.js'
import NamePrompt from '../user/NamePrompt.js'
import { createDocument } from '../lib/api.js'

export default function HomePage() {
  const { user, save } = useUser()
  const [showPrompt, setShowPrompt] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  const handleNew = async () => {
    if (!user) {
      setShowPrompt(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { id } = await createDocument()
      navigate(`/doc/${id}`)
    } catch (err) {
      console.error('createDocument failed', err)
      setError((err as Error).message || '문서 생성에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main>
      <h1>Collaborate Editor</h1>
      {user && <p>환영합니다, <strong style={{ color: user.color }}>{user.name}</strong>.</p>}
      <button onClick={handleNew} disabled={busy}>
        {busy ? '생성 중…' : '새 문서 만들기'}
      </button>
      {error && <p role="alert" style={{ color: 'red' }}>⚠ {error}</p>}
      {showPrompt && (
        <NamePrompt
          onSubmit={(name) => {
            save(name)
            setShowPrompt(false)
          }}
        />
      )}
    </main>
  )
}
