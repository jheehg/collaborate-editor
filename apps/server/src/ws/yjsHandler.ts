import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import * as Y from 'yjs'
import * as syncProtocol from 'y-protocols/sync'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import { DocumentManager } from './DocumentManager.js'
import { requireAuth } from '../auth/middleware.js'

const MESSAGE_SYNC = 0
const MESSAGE_AWARENESS = 1

interface Room {
  doc: Y.Doc
  awareness: awarenessProtocol.Awareness
  sockets: Map<WebSocket, Set<number>>
}

const rooms = new Map<string, Room>()
const pendingRooms = new Map<string, Promise<Room | null>>()

async function getRoom(mgr: DocumentManager, docId: string): Promise<Room | null> {
  if (rooms.has(docId)) return rooms.get(docId)!
  let pending = pendingRooms.get(docId)
  if (!pending) {
    pending = (async () => {
      const doc = await mgr.acquire(docId)
      if (!doc) return null
      const awareness = new awarenessProtocol.Awareness(doc)
      const room: Room = { doc, awareness, sockets: new Map() }
      rooms.set(docId, room)

      doc.on('update', (update: Uint8Array, origin: unknown) => {
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE_SYNC)
        syncProtocol.writeUpdate(encoder, update)
        const msg = encoding.toUint8Array(encoder)
        for (const ws of room.sockets.keys()) {
          if (ws !== origin) safeSend(ws, msg)
        }
      })

      awareness.on(
        'update',
        (
          { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
          origin: unknown,
        ) => {
          const changed = added.concat(updated, removed)

          // Track which awareness clientIDs are owned by which socket
          if (origin && typeof origin === 'object' && room.sockets.has(origin as WebSocket)) {
            const ids = room.sockets.get(origin as WebSocket)!
            for (const id of added) ids.add(id)
            for (const id of updated) ids.add(id)
            for (const id of removed) ids.delete(id)
          }

          const encoder = encoding.createEncoder()
          encoding.writeVarUint(encoder, MESSAGE_AWARENESS)
          encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, changed))
          const msg = encoding.toUint8Array(encoder)
          for (const ws of room.sockets.keys()) {
            if (ws !== origin) safeSend(ws, msg)
          }
        },
      )

      return room
    })()
    pendingRooms.set(docId, pending)
    pending.finally(() => pendingRooms.delete(docId))
  }
  return pending
}

function safeSend(ws: WebSocket, data: Uint8Array) {
  if (ws.readyState === ws.OPEN) ws.send(data)
}

export async function registerYjsHandler(app: FastifyInstance, mgr: DocumentManager) {
  app.get<{ Params: { docId: string } }>(
    '/yjs/:docId',
    { websocket: true, preHandler: requireAuth },
    async (socket, req) => {
      const { docId } = req.params
      const room = await getRoom(mgr, docId)
      if (!room) {
        socket.close(1008, 'document not found')
        return
      }

      room.sockets.set(socket, new Set())

      // Send initial sync step 1
      {
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE_SYNC)
        syncProtocol.writeSyncStep1(encoder, room.doc)
        safeSend(socket, encoding.toUint8Array(encoder))
      }

      // Send current awareness state
      const states = room.awareness.getStates()
      if (states.size > 0) {
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS)
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(states.keys())),
        )
        safeSend(socket, encoding.toUint8Array(encoder))
      }

      socket.on('message', (data: Buffer) => {
        try {
          const decoder = decoding.createDecoder(new Uint8Array(data))
          const messageType = decoding.readVarUint(decoder)
          if (messageType === MESSAGE_SYNC) {
            const encoder = encoding.createEncoder()
            encoding.writeVarUint(encoder, MESSAGE_SYNC)
            syncProtocol.readSyncMessage(decoder, encoder, room.doc, socket)
            if (encoding.length(encoder) > 1) safeSend(socket, encoding.toUint8Array(encoder))
          } else if (messageType === MESSAGE_AWARENESS) {
            awarenessProtocol.applyAwarenessUpdate(
              room.awareness,
              decoding.readVarUint8Array(decoder),
              socket,
            )
          }
        } catch (err) {
          app.log.warn({ err }, 'ws message error')
          socket.close(1011, 'protocol error')
        }
      })

      socket.on('close', () => {
        const controlledIds = room.sockets.get(socket)
        room.sockets.delete(socket)
        if (controlledIds && controlledIds.size > 0) {
          awarenessProtocol.removeAwarenessStates(room.awareness, Array.from(controlledIds), null)
        }
        if (room.sockets.size === 0) {
          rooms.delete(docId)
          mgr.release(docId)
        }
      })
    },
  )
}
