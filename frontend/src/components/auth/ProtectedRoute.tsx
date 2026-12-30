import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'

interface ProtectedRouteProps {
  children: React.ReactNode
  allow: 'CITIZEN' | 'ORGANISATION' | 'PLATFORM_ADMIN'
}

export default function ProtectedRoute({ children, allow }: ProtectedRouteProps) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="auth-loading-screen" role="status" aria-live="polite">
        <div className="truck3d-spinner" aria-hidden="true" />
        <span>Verifying your session…</span>
      </div>
    )
  }

  if (!user) {
    const loginPath =
      allow === 'PLATFORM_ADMIN'
        ? '/login/admin'
        : allow === 'ORGANISATION'
          ? '/login/organisation'
          : '/login/citizen'
    return <Navigate to={loginPath} state={{ from: location.pathname }} replace />
  }

  if (allow === 'PLATFORM_ADMIN' && user.primary_role !== 'PLATFORM_ADMIN') {
    return <Navigate to="/login/admin" replace />
  }

  if (allow === 'CITIZEN' && user.primary_role !== 'CITIZEN' && !user.has_citizen_profile) {
    return <Navigate to="/login/citizen" replace />
  }

  if (allow === 'ORGANISATION') {
    const hasActiveOrg = user.memberships.some(
      (m) => m.organisation_status === 'ACTIVE' && m.status === 'ACTIVE'
    )
    if (!hasActiveOrg) {
      return <Navigate to="/login/organisation" replace />
    }
  }

  return <>{children}</>
}
