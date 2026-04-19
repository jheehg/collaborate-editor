import { describe, it, expect, beforeEach, afterAll, beforeAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { WebSocket } from 'ws'
import { buildApp } from '../src/app.js'
import { createDocument } from '../src/services/documentService.js'
import { truncateAll, closeDb } from './helpers.js'

;(globalThis as any).WebSocket = WebSocket

let app: FastifyInstance
let baseUrl: string

beforeAll(async () => {
  app = await buildApp()
  const addr = await app.listen({ port: 0, host: '127.0.0.1' })
  baseUrl = addr.replace('http', 'ws')
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

function connect(docId: string, doc: Y.Doc) {
  return new WebsocketProvider(baseUrl + '/yjs', docId, doc, {
    connect: true,
    WebSocketPolyfill: WebSocket as any,
    params: {},
  })
}

async function waitFor(condition: () => boolean, timeoutMs = 5000) {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise((r) => setTimeout(r, 50))
  }
}

describe('Y.js round-trip over WebSocket', () => {
  it('propagates edits from A to B', async () => {
    const { id } = await createDocument()

    const docA = new Y.Doc()
    const docB = new Y.Doc()
    const provA = connect(id, docA)
    const provB = connect(id, docB)

    await waitFor(() => provA.wsconnected && provB.wsconnected)

    docA.getText('content').insert(0, 'Hello')

    await waitFor(() => docB.getText('content').toString() === 'Hello')
    expect(docB.getText('content').toString()).toBe('Hello')

    provA.destroy()
    provB.destroy()
  })

  it("cleans up A's awareness entry from B after A disconnects", async () => {
    const { id } = await createDocument()

    const docA = new Y.Doc()
    const docB = new Y.Doc()
    const provA = connect(id, docA)
    const provB = connect(id, docB)

    await waitFor(() => provA.wsconnected && provB.wsconnected)

    provA.awareness.setLocalStateField('user', { name: 'A' })

    await waitFor(() => {
      for (const [, state] of provB.awareness.getStates()) {
        if ((state as any).user?.name === 'A') return true
      }
      return false
    })

    provA.destroy()

    await waitFor(() => {
      for (const [, state] of provB.awareness.getStates()) {
        if ((state as any).user?.name === 'A') return false
      }
      return true
    })

    provB.destroy()
  })
})
