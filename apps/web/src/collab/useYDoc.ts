import { useEffect, useState } from 'react'
import * as Y from 'yjs'

export function useYDoc(docId: string): Y.Doc {
  const [doc] = useState(() => new Y.Doc())

  useEffect(() => {
    return () => doc.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId])

  return doc
}
