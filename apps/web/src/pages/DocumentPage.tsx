import { useParams } from 'react-router-dom'

export default function DocumentPage() {
  const { docId } = useParams<{ docId: string }>()
  return <main><h1>문서 {docId}</h1><p>Task 23에서 실제 에디터 연결됩니다.</p></main>
}
