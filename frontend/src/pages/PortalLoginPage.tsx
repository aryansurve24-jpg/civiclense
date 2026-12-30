import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Building2, Shield, UserCheck } from 'lucide-react'
import AuthLayout from '../components/auth/AuthLayout'
import { useAuth } from '../contexts/AuthContext'
import { ApiError, apiRequest, type AuthSessionResponse } from '../services/api'

interface PortalLoginPageProps {
  portal: 'CITIZEN' | 'ORGANISATION' | 'PLATFORM_ADMIN'
}

const META = {
  CITIZEN: {
    endpoint: '/api/auth/login/citizen',
    title: 'Citizen sign in',
    subtitle: 'Access your personal waste contribution portal.',
    icon: UserCheck,
    registerLink: { to: '/register/citizen', label: 'New citizen? Create an account' },
    defaultRedirect: '/dashboard/citizen',
  },
  ORGANISATION: {
    endpoint: '/api/auth/login/organisation',
    title: 'NGO / Municipal Authority sign in',
    subtitle: 'Sign in with an approved organisation account.',
    icon: Building2,
    registerLink: { to: '/register/organisation', label: 'Need access? Submit an organisation application' },
    defaultRedirect: '/dashboard/organisation',
  },
  PLATFORM_ADMIN: {
    endpoint: '/api/auth/login/admin',
    title: 'Platform Administrator sign in',
    subtitle: 'Restricted portal. Accounts are provisioned securely by backend administrators only.',
    icon: Shield,
    registerLink: null,
    defaultRedirect: '/dashboard/admin',
  },
}

export default function PortalLoginPage({ portal }: PortalLoginPageProps) {
  const meta = META[portal]
  const Icon = meta.icon
  const navigate = useNavigate()
  const { applySession } = useAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const resp = await apiRequest<AuthSessionResponse>(meta.endpoint, {
        method: 'POST',
        body: JSON.stringify({ email, password, remember_me: rememberMe }),
      })
      applySession({ ...resp, login_portal: portal })
      navigate(resp.redirect_to || meta.defaultRedirect, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <Link to="/login" className="auth-back">
        <ArrowLeft size={14} /> All sign-in options
      </Link>

      <div className="auth-card">
        <div className="portal-icon"><Icon size={21} /></div>
        <h1>{meta.title}</h1>
        <p className="auth-card-sub">{meta.subtitle}</p>

        {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            <span>Email address</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.org"
            />
          </label>

          <label>
            <span>Password</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
          </label>

          <div className="auth-row-between">
            <label className="auth-check">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />
              <span>Remember me</span>
            </label>
            <Link to="/forgot-password" className="auth-link-subtle">Forgot password?</Link>
          </div>

          <button type="submit" className="auth-btn-primary auth-btn-full" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {meta.registerLink && (
          <div className="auth-card-footer">
            <Link to={meta.registerLink.to} className="auth-link-subtle">
              {meta.registerLink.label}
            </Link>
          </div>
        )}
      </div>
    </AuthLayout>
  )
}
