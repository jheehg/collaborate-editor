import type {
  AuthResponse,
  CreateDocumentResponse,
  DocumentListResponse,
  ErrorResponse,
  LoginRequest,
  RegisterRequest,
  UpdateDocumentRequest,
  UpdateProfileRequest,
  UploadImageResponse,
} from '@collab/shared'
import { API_BASE } from './env.js'

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message)
  }
}

async function call<T>(
  path: string,
  init: RequestInit = {},
  jsonBody?: unknown,
): Promise<T> {
  const headers = new Headers(init.headers as Record<string, string> | undefined)
  let body = init.body
  if (jsonBody !== undefined) {
    headers.set('content-type', 'application/json')
    body = JSON.stringify(jsonBody)
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    body,
    credentials: 'include',
  })
  if (res.status === 204) return undefined as T
  if (!res.ok) {
    let code = `HTTP_${res.status}`
    let message = res.statusText
    try {
      const err = (await res.json()) as ErrorResponse
      code = err.error.code
      message = err.error.message
    } catch {}
    throw new ApiError(code, message, res.status)
  }
  return (await res.json()) as T
}

// Auth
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

// Documents
export const listDocuments = () =>
  call<DocumentListResponse>('/api/documents')
export const createDocument = () =>
  call<CreateDocumentResponse>('/api/documents', { method: 'POST' })
export const renameDocument = (id: string, body: UpdateDocumentRequest) =>
  call<{ id: string; title: string; titlePinned: boolean }>(
    `/api/documents/${id}`,
    { method: 'PATCH' },
    body,
  )
export const deleteDocument = (id: string) =>
  call<void>(`/api/documents/${id}`, { method: 'DELETE' })

// Images
export async function uploadImage(file: File, documentId: string): Promise<UploadImageResponse> {
  const form = new FormData()
  form.append('documentId', documentId)
  form.append('file', file)
  const res = await fetch(`${API_BASE}/api/images`, {
    method: 'POST',
    body: form,
    credentials: 'include',
  })
  if (!res.ok) {
    let code = `HTTP_${res.status}`
    let message = res.statusText
    try {
      const err = (await res.json()) as ErrorResponse
      code = err.error.code
      message = err.error.message
    } catch {}
    throw new ApiError(code, message, res.status)
  }
  return (await res.json()) as UploadImageResponse
}
