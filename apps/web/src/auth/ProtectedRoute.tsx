import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from './useAuth.js'

export default function ProtectedRoute() {
  const { user, isLoading } = useAuth()
  if (isLoading) {
    return <main><p>Loading…</p></main>
  }
  if (!user) {
    return <Navigate to="/login" replace />
  }
  return <Outlet />
}
