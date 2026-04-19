import type { CreateDocumentResponse, UploadImageResponse, ErrorResponse } from '@collab/shared'
import { API_BASE } from './env.js'

async function parseOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let code = 'HTTP_' + res.status
    let message = res.statusText
    try {
      const body = (await res.json()) as ErrorResponse
      code = body.error.code
      message = body.error.message
    } catch {}
    const err = new Error(message)
    ;(err as any).code = code
    throw err
  }
  return (await res.json()) as T
}

export async function createDocument(): Promise<CreateDocumentResponse> {
  return parseOrThrow(await fetch(`${API_BASE}/api/documents`, { method: 'POST' }))
}

export async function uploadImage(file: File, documentId: string): Promise<UploadImageResponse> {
  const form = new FormData()
  form.append('documentId', documentId)
  form.append('file', file)
  return parseOrThrow(
    await fetch(`${API_BASE}/api/images`, { method: 'POST', body: form }),
  )
}
