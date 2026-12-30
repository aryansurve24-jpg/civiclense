import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { apiRequest, setCsrfToken, type AuthSessionResponse, type AuthUser } from '../services/api'

interface AuthContextValue {
  user: AuthUser | null
  loginPortal: string | null
  loading: boolean
  refreshSession: () => Promise<void>
  applySession: (resp: AuthSessionResponse) => void
  updateUser: (nextUser: AuthUser) => void
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loginPortal, setLoginPortal] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const refreshSession = useCallback(async () => {
    try {
      const resp = await apiRequest<AuthSessionResponse>('/api/auth/me')
      setUser(resp.user)
      setLoginPortal(resp.login_portal || null)
      setCsrfToken(resp.csrf_token || null)
    } catch {
      setUser(null)
      setLoginPortal(null)
      setCsrfToken(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshSession()
  }, [refreshSession])

  const applySession = useCallback((resp: AuthSessionResponse) => {
    setUser(resp.user)
    setLoginPortal(resp.login_portal || null)
    setCsrfToken(resp.csrf_token || null)
  }, [])

  const updateUser = useCallback((nextUser: AuthUser) => {
    setUser(nextUser)
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
    } finally {
      setUser(null)
      setLoginPortal(null)
      setCsrfToken(null)
    }
  }, [])

  return (
    <AuthContext.Provider value={{ user, loginPortal, loading, refreshSession, applySession, updateUser, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
