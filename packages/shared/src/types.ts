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
  email: string
  displayName: string
  color: string
  createdAt: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface RegisterRequest {
  email: string
  password: string
  displayName: string
}

export interface AuthResponse {
  user: User
}

export interface UpdateProfileRequest {
  displayName?: string
  color?: string
  currentPassword?: string
  newPassword?: string
}

export interface DocumentListItem {
  id: string
  title: string
  updatedAt: string
  ownerId: string
}

export interface DocumentListResponse {
  documents: DocumentListItem[]
}

export interface UpdateDocumentRequest {
  title: string
}
