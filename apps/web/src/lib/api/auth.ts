import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UpdateProfileRequest,
} from '@collab/shared'
import { call } from './client.js'

export const registerAccount = (body: RegisterRequest) =>
  call<AuthResponse>('/api/auth/register', { method: 'POST' }, body)

export const login = (body: LoginRequest) =>
  call<AuthResponse>('/api/auth/login', { method: 'POST' }, body)

export const logout = () =>
  call<void>('/api/auth/logout', { method: 'POST' })

export const me = () =>
  call<AuthResponse>('/api/auth/me')

export const updateProfile = (body: UpdateProfileRequest) =>
  call<AuthResponse>('/api/users/me', { method: 'PATCH' }, body)
