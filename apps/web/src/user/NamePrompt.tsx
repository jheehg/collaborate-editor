import { useState } from 'react'

interface Props {
  onSubmit: (name: string) => void
}

export default function NamePrompt({ onSubmit }: Props) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    const trimmed = value.trim()
    if (trimmed.length < 1 || trimmed.length > 30) {
      setError('이름은 1–30자여야 합니다.')
      return
    }
    onSubmit(trimmed)
  }

  return (
    <div role="dialog" aria-label="이름 입력"
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div style={{ background: 'white', padding: 24, borderRadius: 8, minWidth: 320 }}>
        <h2>이름을 입력하세요</h2>
        <input
          autoFocus value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
          style={{ width: '100%', padding: 8, fontSize: 16 }}
        />
        {error && <p style={{ color: 'red' }}>{error}</p>}
        <button onClick={submit} style={{ marginTop: 12 }}>시작</button>
      </div>
    </div>
  )
}
