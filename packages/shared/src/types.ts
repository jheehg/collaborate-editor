export interface DocumentMeta {
  id: string
  createdAt: string
  updatedAt: string
}

export interface CreateDocumentResponse {
  id: string
}

export interface UploadImageResponse {
  id: string
  url: string
}

export interface ErrorResponse {
  error: {
    code: string
    message: string
  }
}

export interface User {
  id: string
  name: string
  color: string
}
