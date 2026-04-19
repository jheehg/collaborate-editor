import { useEditor, EditorContent } from '@tiptap/react'
import type * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'
import { buildExtensions } from './extensions.js'
import Toolbar from './Toolbar.js'

interface Props {
  ydoc: Y.Doc
  awareness: Awareness
  user: { name: string; color: string }
}

export default function Editor({ ydoc, awareness, user }: Props) {
  const editor = useEditor({
    extensions: buildExtensions({ ydoc, awareness, user }),
  })
  return (
    <>
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </>
  )
}
