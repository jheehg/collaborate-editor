import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { DocumentListItem } from '@collab/shared'
import { useAuth } from '../auth/useAuth.js'
import * as api from '../lib/api/index.js'
import { ApiError } from '../lib/api/index.js'

export default function DocumentListPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [docs, setDocs] = useState<DocumentListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setError(null)
    try {
      const res = await api.listDocuments()
      setDocs(res.documents)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '목록을 불러오지 못했습니다')
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const onCreate = async () => {
    setBusy(true)
    setError(null)
    try {
      const { id } = await api.createDocument()
      navigate(`/doc/${id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '문서 생성에 실패했습니다')
    } finally {
      setBusy(false)
    }
  }

  const onRename = async (id: string) => {
    const next = window.prompt('새 제목', '')
    if (next == null) return
    try {
      await api.renameDocument(id, { title: next })
      await reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '이름변경 실패')
    }
  }

  const onDelete = async (id: string) => {
    if (!window.confirm('정말 삭제하시겠어요?')) return
    try {
      await api.deleteDocument(id)
      await reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '삭제 실패')
    }
  }

  const onLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <main>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h1 style={{ margin: 0 }}>내 문서</h1>
        <span style={{ marginLeft: 'auto', color: user?.color }}>{user?.displayName}</span>
        <Link to="/profile">프로필</Link>
        <button onClick={onLogout}>로그아웃</button>
      </header>

      <div style={{ margin: '16px 0' }}>
        <button onClick={onCreate} disabled={busy}>
          {busy ? '생성 중…' : '+ 새 문서'}
        </button>
      </div>

      {error && <p role="alert" style={{ color: 'red' }}>⚠ {error}</p>}
      {docs == null && <p>Loading…</p>}
      {docs != null && docs.length === 0 && <p>아직 문서가 없습니다.</p>}
      {docs != null && docs.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {docs.map((d) => (
            <li key={d.id} style={{ display: 'flex', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #eee' }}>
              <Link to={`/doc/${d.id}`} style={{ flex: 1 }}>
                <strong>{d.title}</strong>
                <small style={{ display: 'block', color: '#666' }}>{new Date(d.updatedAt).toLocaleString()}</small>
              </Link>
              <button onClick={() => onRename(d.id)} style={{ marginRight: 4 }}>이름변경</button>
              <button onClick={() => onDelete(d.id)}>삭제</button>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
