import type { ErrorResponse } from '@collab/shared'
import { API_BASE } from '../env.js'

export { API_BASE }

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message)
  }
}

export async function call<T>(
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
