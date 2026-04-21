import type { Editor } from '@tiptap/react'
import { uploadImage } from '../lib/api/index.js'

export function wireImageUpload(editor: Editor, docId: string) {
  const handleFiles = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue
      try {
        const { url } = await uploadImage(file, docId)
        editor.chain().focus().setImage({ src: url }).run()
      } catch (err) {
        console.error('image upload failed', err)
        window.alert('이미지 업로드 실패')
      }
    }
  }

  editor.view.dom.addEventListener('paste', (event) => {
    const items = (event as ClipboardEvent).clipboardData?.files
    if (items && items.length > 0) {
      event.preventDefault()
      void handleFiles(items)
    }
  })

  editor.view.dom.addEventListener('drop', (event) => {
    const files = (event as DragEvent).dataTransfer?.files
    if (files && files.length > 0) {
      event.preventDefault()
      void handleFiles(files)
    }
  })
}
