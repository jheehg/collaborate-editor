import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { ApiError } from '../lib/api/index.js'

const PALETTE = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4',
  '#3b82f6', '#8b5cf6', '#ec4899', '#10b981', '#f59e0b',
]

export default function ProfilePage() {
  const { user, updateProfile } = useAuth()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [color, setColor] = useState(user?.color ?? PALETTE[0])
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const patch: Parameters<typeof updateProfile>[0] = { displayName, color }
      if (newPassword) {
        patch.currentPassword = currentPassword
        patch.newPassword = newPassword
      }
      await updateProfile(patch)
      setMessage('저장되었습니다.')
      setCurrentPassword('')
      setNewPassword('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '저장 실패')
    } finally {
      setBusy(false)
    }
  }

  if (!user) return null

  return (
    <main>
      <header>
        <h1>프로필</h1>
        <p><Link to="/">← 내 문서로</Link></p>
      </header>
      <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 420 }}>
        <label>
          <div>Email (변경 불가)</div>
          <input value={user.email} disabled />
        </label>
        <label>
          <div>Display name</div>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            maxLength={30}
          />
        </label>
        <label>
          <div>Color</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {PALETTE.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setColor(c)}
                aria-label={c}
                style={{
                  width: 28, height: 28,
                  background: c, border: color === c ? '3px solid #000' : '1px solid #ccc',
                  borderRadius: 4, cursor: 'pointer',
                }}
              />
            ))}
          </div>
        </label>

        <fieldset style={{ marginTop: 16 }}>
          <legend>비밀번호 변경 (선택)</legend>
          <label>
            <div>현재 비밀번호</div>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
          </label>
          <label>
            <div>새 비밀번호 (8자 이상)</div>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
            />
          </label>
        </fieldset>

        {error && <p role="alert" style={{ color: 'red' }}>⚠ {error}</p>}
        {message && <p style={{ color: 'green' }}>{message}</p>}
        <button type="submit" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
      </form>
    </main>
  )
}
