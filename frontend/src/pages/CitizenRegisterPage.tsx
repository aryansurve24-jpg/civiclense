import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, UserPlus } from 'lucide-react'
import AuthLayout from '../components/auth/AuthLayout'
import { useAuth } from '../contexts/AuthContext'
import { ApiError, apiRequest, type AuthSessionResponse } from '../services/api'

export default function CitizenRegisterPage() {
  const navigate = useNavigate()
  const { applySession } = useAuth()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    if (!acceptTerms) {
      setError('Please accept the terms and privacy notice.')
      return
    }
    setSubmitting(true)
    try {
      const resp = await apiRequest<AuthSessionResponse>('/api/auth/register/citizen', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName,
          email,
          phone,
          password,
          confirm_password: confirmPassword,
          accept_terms: acceptTerms,
        }),
      })
      applySession({ ...resp, login_portal: 'CITIZEN' })
      navigate(resp.redirect_to || '/dashboard/citizen', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <Link to="/login/citizen" className="auth-back">
        <ArrowLeft size={14} /> Back to citizen sign in
      </Link>

      <div className="auth-card">
        <div className="portal-icon"><UserPlus size={21} /></div>
        <h1>Create citizen account</h1>
        <p className="auth-card-sub">
          The server automatically assigns the standard Citizen role.
        </p>

        {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            <span>Full name</span>
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </label>

          <label>
            <span>Email address</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>

          <label>
            <span>Phone number</span>
            <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
          </label>

          <div className="auth-two-col">
            <label>
              <span>Password</span>
              <input type="password" required autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>
              <span>Confirm password</span>
              <input type="password" required autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            </label>
          </div>
          <small className="auth-help">At least 8 characters with uppercase, lowercase, and a number.</small>

          <label className="auth-check auth-check-block">
            <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
            <span>I accept the terms of service and privacy notice (no personal profiling).</span>
          </label>

          <button type="submit" className="auth-btn-primary auth-btn-full" disabled={submitting}>
            {submitting ? 'Creating account…' : 'Create citizen account'}
          </button>
        </form>
      </div>
    </AuthLayout>
  )
}
