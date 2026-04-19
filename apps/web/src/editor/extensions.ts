import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCursor from '@tiptap/extension-collaboration-cursor'
import type * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'

interface Options {
  ydoc: Y.Doc
  awareness: Awareness
  user: { name: string; color: string }
}

export function buildExtensions({ ydoc, awareness, user }: Options) {
  return [
    StarterKit.configure({ history: false }),
    Link.configure({ openOnClick: false }),
    Image,
    Table.configure({ resizable: true }),
    TableRow,
    TableCell,
    TableHeader,
    Collaboration.configure({ document: ydoc }),
    CollaborationCursor.configure({ provider: { awareness } as any, user }),
  ]
}
