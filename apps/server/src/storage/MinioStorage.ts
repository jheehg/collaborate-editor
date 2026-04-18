import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from '@aws-sdk/client-s3'
import type { ObjectStorage } from './ObjectStorage.js'
import { config } from '../config.js'

export class MinioStorage implements ObjectStorage {
  private client: S3Client
  private bucket: string

  constructor() {
    this.client = new S3Client({
      endpoint: config.s3.endpoint,
      region: config.s3.region,
      credentials: { accessKeyId: config.s3.accessKey, secretAccessKey: config.s3.secretKey },
      forcePathStyle: true,
    })
    this.bucket = config.s3.bucket
  }

  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }))
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }))
    }
  }

  async upload(key: string, body: Buffer, mimeType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: mimeType,
      }),
    )
  }

  async getStream(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
    if (!res.Body) throw new Error('Empty body from S3')
    return {
      body: res.Body as NodeJS.ReadableStream,
      mimeType: res.ContentType ?? 'application/octet-stream',
      size: Number(res.ContentLength ?? 0),
    }
  }

  publicUrl(id: string): string {
    return `${config.s3.publicBase}/${id}`
  }
}
