import { describe, it, expect, beforeAll } from 'vitest'
import { MinioStorage } from '../src/storage/MinioStorage.js'

const storage = new MinioStorage()

beforeAll(async () => {
  await storage.ensureBucket()
})

describe('MinioStorage', () => {
  it('uploads and reads back the same bytes', async () => {
    const key = `test/${Date.now()}.bin`
    const payload = Buffer.from('hello-minio')
    await storage.upload(key, payload, 'application/octet-stream')

    const { body, mimeType, size } = await storage.getStream(key)
    const chunks: Buffer[] = []
    for await (const chunk of body as any) chunks.push(Buffer.from(chunk))
    const read = Buffer.concat(chunks)

    expect(read.toString()).toBe('hello-minio')
    expect(mimeType).toBe('application/octet-stream')
    expect(size).toBe(payload.length)
  })
})
