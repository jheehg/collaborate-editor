import { useEditor, EditorContent } from '@tiptap/react'
import { useEffect } from 'react'
import type * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'
import { buildExtensions } from './extensions.js'
import Toolbar from './Toolbar.js'
import { wireImageUpload } from './ImageUploadHandler.js'

interface Props {
  ydoc: Y.Doc
  awareness: Awareness
  user: { name: string; color: string }
  docId: string
}

export default function Editor({ ydoc, awareness, user, docId }: Props) {
  const editor = useEditor({
    extensions: buildExtensions({ ydoc, awareness, user }),
  })

  useEffect(() => {
    if (!editor) return
    wireImageUpload(editor, docId)
  }, [editor, docId])

  return (
    <>
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </>
  )
}
