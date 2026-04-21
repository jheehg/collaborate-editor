import { describe, it, expect, beforeEach, afterAll, beforeAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { WebSocket } from 'ws'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'

;(globalThis as any).WebSocket = WebSocket

let app: FastifyInstance
let baseUrl: string
let cookie: string

function extractSid(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] ?? '' : (setCookie ?? '')
  const match = header.match(/sid=([^;]+)/)
  return match?.[1] ?? ''
}

beforeAll(async () => {
  app = await buildApp()
  const addr = await app.listen({ port: 0, host: '127.0.0.1' })
  baseUrl = addr.replace('http', 'ws')
})
beforeEach(async () => {
  await truncateAll()
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@x.com', password: 'pass1234', displayName: 'Alice' },
  })
  cookie = `sid=${extractSid(res.headers['set-cookie'])}`
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

async function createDocumentForCurrentUser(): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/documents',
    headers: { cookie },
  })
  return (res.json() as { id: string }).id
}

async function waitFor(condition: () => boolean, timeoutMs = 5000) {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise((r) => setTimeout(r, 50))
  }
}

// Subclass ws WebSocket to inject cookie header on handshake
function makeAuthenticatedWsClass(cookieHeader: string) {
  return class extends WebSocket {
    constructor(url: string, protocols?: any) {
      super(url, protocols, { headers: { cookie: cookieHeader } } as any)
    }
  }
}

describe('Y.js round-trip over WebSocket (authenticated)', () => {
  it('propagates edits from A to B when both are logged in', async () => {
    const id = await createDocumentForCurrentUser()

    const docA = new Y.Doc()
    const docB = new Y.Doc()
    const AuthedWs = makeAuthenticatedWsClass(cookie)
    const provA = new WebsocketProvider(baseUrl + '/yjs', id, docA, {
      connect: true,
      WebSocketPolyfill: AuthedWs as any,
    } as any)
    const provB = new WebsocketProvider(baseUrl + '/yjs', id, docB, {
      connect: true,
      WebSocketPolyfill: AuthedWs as any,
    } as any)

    await waitFor(() => provA.wsconnected && provB.wsconnected)
    docA.getText('content').insert(0, 'Hello')
    await waitFor(() => docB.getText('content').toString() === 'Hello')

    provA.destroy()
    provB.destroy()
  })

  it('rejects WS connection without a session cookie', async () => {
    const id = await createDocumentForCurrentUser()
    const doc = new Y.Doc()
    let closeCode: number | null = null

    const prov = new WebsocketProvider(baseUrl + '/yjs', id, doc, {
      connect: true,
      WebSocketPolyfill: WebSocket as any,
    } as any)
    prov.on('connection-close', (evt: any) => {
      closeCode = evt?.code ?? null
    })

    await new Promise((r) => setTimeout(r, 1500))
    expect(prov.wsconnected).toBe(false)
    prov.destroy()
  })
})
