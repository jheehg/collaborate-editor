import type { Editor } from '@tiptap/react'

interface Props {
  editor: Editor | null
}

export default function Toolbar({ editor }: Props) {
  if (!editor) return null

  const btn = (label: string, action: () => void, active?: boolean) => (
    <button
      onClick={action}
      style={{
        fontWeight: active ? 'bold' : 'normal',
        background: active ? '#eee' : 'transparent',
      }}
    >
      {label}
    </button>
  )

  const promptUrl = (label: string) => {
    const url = window.prompt(`${label} URL`)
    return url?.trim() || null
  }

  return (
    <div style={{ display: 'flex', gap: 4, padding: '8px 0', flexWrap: 'wrap' }}>
      {btn('B', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
      {btn('I', () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic'))}
      {btn('H1', () => editor.chain().focus().toggleHeading({ level: 1 }).run(), editor.isActive('heading', { level: 1 }))}
      {btn('H2', () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 }))}
      {btn('• List', () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList'))}
      {btn('🔗 Link', () => {
        const href = promptUrl('Link')
        if (href) editor.chain().focus().setLink({ href }).run()
      })}
      {btn('⊞ Table', () =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      )}
      {btn('🖼 Image', () => {
        const src = promptUrl('Image')
        if (src) editor.chain().focus().setImage({ src }).run()
      })}
    </div>
  )
}
