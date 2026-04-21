import type {
  CreateDocumentResponse,
  DocumentListResponse,
  UpdateDocumentRequest,
} from '@collab/shared'
import { call } from './client.js'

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
