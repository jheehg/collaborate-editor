import { useParams } from 'react-router-dom'

export default function DocumentPage() {
  const { docId } = useParams()
  return <main><h1>Document: {docId}</h1></main>
}
