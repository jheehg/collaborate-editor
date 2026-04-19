import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUser } from '../user/useUser.js'
import NamePrompt from '../user/NamePrompt.js'
import { createDocument } from '../lib/api.js'

export default function HomePage() {
  const { user, save } = useUser()
  const [showPrompt, setShowPrompt] = useState(false)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  const handleNew = async () => {
    if (!user) {
      setShowPrompt(true)
      return
    }
    setBusy(true)
    try {
      const { id } = await createDocument()
      navigate(`/doc/${id}`)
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
