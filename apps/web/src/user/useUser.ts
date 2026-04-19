import { useEffect, useState } from 'react'
import { nanoid } from 'nanoid'
import { colorForName } from './color.js'

const KEY = 'collab:user'

export interface UserIdentity {
  id: string
  name: string
  color: string
}

function load(): UserIdentity | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as UserIdentity
    return parsed.id && parsed.name ? parsed : null
  } catch {
    return null
  }
}

export function useUser() {
  const [user, setUser] = useState<UserIdentity | null>(() => load())

  const save = (name: string) => {
    const next: UserIdentity = {
      id: user?.id ?? nanoid(),
      name,
      color: colorForName(name),
    }
    localStorage.setItem(KEY, JSON.stringify(next))
    setUser(next)
  }

  useEffect(() => {
    if (user) localStorage.setItem(KEY, JSON.stringify(user))
  }, [user])

  return { user, save }
}
