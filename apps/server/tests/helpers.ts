import { sql, db } from '../src/db/client.js'
import { documents, images } from '../src/db/schema.js'

export async function truncateAll() {
  await db.delete(images)
  await db.delete(documents)
}

export async function closeDb() {
  await sql.end({ timeout: 5 })
}
