import { sql, db } from '../src/db/client.js'
import { documents, images, sessions, users } from '../src/db/schema.js'

export async function truncateAll() {
  await db.delete(images)
  await db.delete(documents)
  await db.delete(sessions)
  await db.delete(users)
}

export async function closeDb() {
  await sql.end({ timeout: 5 })
}
