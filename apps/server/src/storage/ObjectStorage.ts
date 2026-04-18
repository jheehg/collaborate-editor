export interface ObjectStorage {
  ensureBucket(): Promise<void>
  upload(key: string, body: Buffer, mimeType: string): Promise<void>
  getStream(key: string): Promise<{ body: NodeJS.ReadableStream; mimeType: string; size: number }>
  publicUrl(id: string): string
}
