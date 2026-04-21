import * as Y from 'yjs'
import {
  loadDocumentBinary,
  saveDocumentBinary,
  updateTitleIfUnpinned,
} from '../services/documentService.js'
import { config } from '../config.js'

interface Entry {
  doc: Y.Doc
  subscribers: number
  releaseTimer: NodeJS.Timeout | null
  saveTimer: NodeJS.Timeout | null
  dirty: boolean
}

function extractTitleFromYDoc(doc: Y.Doc): string {
  // TipTap with Collaboration writes a ProseMirror XmlFragment under 'default'.
  // Inspect children and concatenate text until we have the first non-empty line.
  const fragment = doc.getXmlFragment('default')
  for (let i = 0; i < fragment.length; i++) {
    const el = fragment.get(i)
    if (!el) continue
    const text = (el as any).toString?.() ?? ''
    const plain = text.replace(/<[^>]+>/g, '').trim()
    if (plain.length > 0) {
      return plain.slice(0, 200)
    }
  }
  return 'Untitled'
}

export class DocumentManager {
  private entries = new Map<string, Entry>()
  private loading = new Map<string, Promise<Entry | null>>()

  async acquire(docId: string): Promise<Y.Doc | null> {
    let entry = this.entries.get(docId)
    if (!entry) {
      let loadPromise = this.loading.get(docId)
      if (!loadPromise) {
        loadPromise = this.loadEntry(docId)
        this.loading.set(docId, loadPromise)
        loadPromise.finally(() => {
          this.loading.delete(docId)
        })
      }
      const loaded = await loadPromise
      if (!loaded) return null
      entry = loaded
    }
    if (entry.releaseTimer) {
      clearTimeout(entry.releaseTimer)
      entry.releaseTimer = null
    }
    entry.subscribers += 1
    return entry.doc
  }

  private async loadEntry(docId: string): Promise<Entry | null> {
    const binary = await loadDocumentBinary(docId)
    if (!binary) return null
    const existing = this.entries.get(docId)
    if (existing) return existing
    const doc = new Y.Doc()
    Y.applyUpdate(doc, binary)
    const entry: Entry = {
      doc,
      subscribers: 0,
      releaseTimer: null,
      saveTimer: null,
      dirty: false,
    }
    this.entries.set(docId, entry)
    this.attachAutoSave(docId, entry)
    return entry
  }

  release(docId: string): void {
    const entry = this.entries.get(docId)
    if (!entry) return
    entry.subscribers = Math.max(0, entry.subscribers - 1)
    if (entry.subscribers === 0 && !entry.releaseTimer) {
      entry.releaseTimer = setTimeout(() => {
        void this.flushIfDirty(docId, entry)
        this.entries.delete(docId)
      }, config.docReleaseGraceMs)
    }
  }

  private attachAutoSave(docId: string, entry: Entry) {
    entry.doc.on('update', () => {
      entry.dirty = true
      if (entry.saveTimer) clearTimeout(entry.saveTimer)
      entry.saveTimer = setTimeout(() => {
        void this.flushIfDirty(docId, entry)
      }, config.debounceSaveMs)
    })
  }

  async flushIfDirty(docId: string, entry: Entry): Promise<void> {
    if (!entry.dirty) return
    entry.dirty = false
    if (entry.saveTimer) {
      clearTimeout(entry.saveTimer)
      entry.saveTimer = null
    }
    const binary = Buffer.from(Y.encodeStateAsUpdate(entry.doc))
    try {
      await saveDocumentBinary(docId, binary)
      const title = extractTitleFromYDoc(entry.doc)
      await updateTitleIfUnpinned(docId, title)
    } catch (err) {
      entry.dirty = true
      throw err
    }
  }

  async flushAll(): Promise<void> {
    for (const [docId, entry] of this.entries) {
      try {
        await this.flushIfDirty(docId, entry)
      } catch {
        // best-effort on shutdown
      }
    }
  }

  _internalGet(docId: string) {
    return this.entries.get(docId)
  }
}
