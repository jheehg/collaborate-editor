import { useEffect, useState } from 'react'
import * as Y from 'yjs'

export function useYDoc(): Y.Doc {
  const [doc] = useState(() => new Y.Doc())

  useEffect(() => {
    return () => {
      doc.destroy()
    }
  }, [doc])

  return doc
}
