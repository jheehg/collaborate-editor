import { Routes, Route, useParams } from 'react-router-dom'
import LoginPage from './pages/LoginPage.js'
import RegisterPage from './pages/RegisterPage.js'
import DocumentListPage from './pages/DocumentListPage.js'
import DocumentPage from './pages/DocumentPage.js'
import ProfilePage from './pages/ProfilePage.js'
import ProtectedRoute from './auth/ProtectedRoute.js'

function DocumentRoute() {
  const { docId } = useParams<{ docId: string }>()
  return <DocumentPage key={docId} />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<DocumentListPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/doc/:docId" element={<DocumentRoute />} />
      </Route>
    </Routes>
  )
}
