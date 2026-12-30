import React, { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, KeyRound, Mail } from 'lucide-react'
import AuthLayout from '../components/auth/AuthLayout'
import { ApiError, apiRequest } from '../services/api'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ message: string; email_sent: boolean; email_status: string; dev_reset_link?: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const resp = await apiRequest<typeof result>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setResult(resp)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to process password reset request.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <Link to="/login" className="auth-back">
        <ArrowLeft size={14} /> Back to sign in
      </Link>
      <div className="auth-card">
        <div className="portal-icon"><Mail size={21} /></div>
        <h1>Forgot password</h1>
        <p className="auth-card-sub">Enter your account email to request a password reset link.</p>

        {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
        {result && (
          <div className="auth-alert auth-alert-info">
            <p>{result.message}</p>
            {!result.email_sent && (
              <p className="auth-help">
                Email delivery status: <strong>{result.email_status}</strong>. Configure SMTP environment variables to deliver real emails.
              </p>
            )}
            {result.dev_reset_link && (
              <p className="auth-help">
                Development preview link: <a href={result.dev_reset_link}>Open reset link</a>
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            <span>Email address</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button type="submit" className="auth-btn-primary auth-btn-full" disabled={submitting}>
            {submitting ? 'Requesting…' : 'Request reset link'}
          </button>
        </form>
      </div>
    </AuthLayout>
  )
}

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const [token, setToken] = useState(params.get('token') || '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setSubmitting(true)
    try {
      const resp = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password, confirm_password: confirmPassword }),
      })
      setSuccess(resp.message)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reset password.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <Link to="/login" className="auth-back">
        <ArrowLeft size={14} /> Back to sign in
      </Link>
      <div className="auth-card">
        <div className="portal-icon"><KeyRound size={21} /></div>
        <h1>Reset password</h1>
        <p className="auth-card-sub">Choose a strong new password. All existing sessions will be revoked.</p>

        {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
        {success ? (
          <>
            <div className="auth-alert auth-alert-success">{success}</div>
            <Link to="/login" className="auth-btn-primary auth-btn-full">Go to sign in</Link>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <label>
              <span>Reset token</span>
              <input required value={token} onChange={(e) => setToken(e.target.value)} />
            </label>
            <label>
              <span>New password</span>
              <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>
              <span>Confirm new password</span>
              <input type="password" required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            </label>
            <button type="submit" className="auth-btn-primary auth-btn-full" disabled={submitting}>
              {submitting ? 'Updating…' : 'Update password'}
            </button>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
