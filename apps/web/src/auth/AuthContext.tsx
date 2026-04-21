import { createContext, useCallback, useEffect, useState, type ReactNode } from 'react'
import type { User, UpdateProfileRequest } from '@collab/shared'
import * as api from '../lib/api/index.js'

export interface AuthContextValue {
  user: User | null
  isLoading: boolean
  register: (email: string, password: string, displayName: string) => Promise<void>
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  updateProfile: (patch: UpdateProfileRequest) => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await api.me()
        if (!cancelled) setUser(res.user)
      } catch {
        if (!cancelled) setUser(null)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const register = useCallback(async (email: string, password: string, displayName: string) => {
    const res = await api.registerAccount({ email, password, displayName })
    setUser(res.user)
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password })
    setUser(res.user)
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setUser(null)
    }
  }, [])

  const updateProfile = useCallback(async (patch: UpdateProfileRequest) => {
    const res = await api.updateProfile(patch)
    setUser(res.user)
  }, [])

  return (
    <AuthContext.Provider value={{ user, isLoading, register, login, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  )
}
