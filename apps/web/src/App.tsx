import { Routes, Route } from 'react-router-dom'
import HomePage from './pages/HomePage.js'
import DocumentPage from './pages/DocumentPage.js'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/doc/:docId" element={<DocumentPage />} />
    </Routes>
  )
}
