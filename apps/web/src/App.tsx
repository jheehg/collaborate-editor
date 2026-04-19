import { Routes, Route, useParams } from 'react-router-dom'
import HomePage from './pages/HomePage.js'
import DocumentPage from './pages/DocumentPage.js'

function DocumentRoute() {
  const { docId } = useParams<{ docId: string }>()
  // key forces a full remount when the docId URL param changes,
  // which gives hooks a clean slate (fresh Y.Doc, provider, awareness).
  return <DocumentPage key={docId} />
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/doc/:docId" element={<DocumentRoute />} />
    </Routes>
  )
}
