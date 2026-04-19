import { useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'

export function useYDoc(docId: string): Y.Doc {
  const [doc, setDoc] = useState(() => new Y.Doc())
  const prevDocIdRef = useRef(docId)

  // If docId changed since last render, destroy the old doc and create a new one
  if (prevDocIdRef.current !== docId) {
    doc.destroy()
    const newDoc = new Y.Doc()
    prevDocIdRef.current = docId
    setDoc(newDoc)
    return newDoc
  }

  useEffect(() => {
    return () => {
      doc.destroy()
    }
  }, [doc])

  return doc
}
