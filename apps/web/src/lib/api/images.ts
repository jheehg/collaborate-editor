import type { ErrorResponse, UploadImageResponse } from '@collab/shared'
import { API_BASE, ApiError } from './client.js'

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
