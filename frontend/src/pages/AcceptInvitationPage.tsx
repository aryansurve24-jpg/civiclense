import React, { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CheckCircle2, MailOpen } from 'lucide-react'
import AuthLayout from '../components/auth/AuthLayout'
import { useAuth } from '../contexts/AuthContext'
import { ApiError, apiRequest, type AuthSessionResponse } from '../services/api'

interface InvitePreview {
  email: string
  invite_kind: string
  member_role: string
  organisation_name: string
  organisation_type: string
  target_org_approval_status: string
  existing_account: boolean
  expires_at: string
}

export default function AcceptInvitationPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { applySession } = useAuth()
  const token = params.get('token') || ''

  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(token))

  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!token) {
      setLoadError('Missing invitation token. Open the link from your invitation.')
      setLoading(false)
      return
    }
    apiRequest<InvitePreview>(`/api/auth/invitations/preview?token=${encodeURIComponent(token)}`)
      .then((data) => setPreview(data))
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : 'Invalid invitation link.'))
      .finally(() => setLoading(false))
  }, [token])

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
      const resp = await apiRequest<Partial<AuthSessionResponse> & { message: string; redirect_to: string }>(
        '/api/auth/invitations/accept',
        {
          method: 'POST',
          body: JSON.stringify({
            token,
            full_name: fullName || 'Existing Member',
            phone: phone || null,
            password,
            confirm_password: confirmPassword,
            accept_terms: acceptTerms,
          }),
        }
      )
      if (resp.user && resp.csrf_token) {
        applySession({ user: resp.user, csrf_token: resp.csrf_token, login_portal: 'ORGANISATION' })
        navigate(resp.redirect_to || '/dashboard/organisation', { replace: true })
      } else {
        setSuccess(resp.message)
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to accept invitation.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <div className="auth-card">
        {loading ? (
          <p className="auth-card-sub">Validating invitation token…</p>
        ) : loadError ? (
          <>
            <div className="auth-alert auth-alert-error" role="alert">{loadError}</div>
            <Link to="/login" className="auth-btn-primary auth-btn-full">Return to sign in</Link>
          </>
        ) : success ? (
          <>
            <div className="portal-icon"><CheckCircle2 size={22} /></div>
            <h1>Invitation accepted</h1>
            <p className="auth-body-copy">{success}</p>
            <Link to="/login/organisation" className="auth-btn-primary auth-btn-full">Go to organisation sign in</Link>
          </>
        ) : preview ? (
          <>
            <div className="portal-icon"><MailOpen size={21} /></div>
            <h1>Join {preview.organisation_name}</h1>
            <p className="auth-card-sub">
              Invited email: <strong>{preview.email}</strong> · Role: <strong>{preview.member_role}</strong> ({preview.organisation_type})
            </p>

            {preview.existing_account && (
              <div className="auth-alert auth-alert-info">
                An account already exists for this email. Enter your existing password to link this organisation membership without losing your personal history.
              </div>
            )}

            {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}

            <form onSubmit={handleSubmit} className="auth-form">
              {!preview.existing_account && (
                <>
                  <label>
                    <span>Full name</span>
                    <input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
                  </label>
                  <label>
                    <span>Phone number (optional)</span>
                    <input value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </label>
                </>
              )}
              <label>
                <span>{preview.existing_account ? 'Existing password' : 'Create password'}</span>
                <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <label>
                <span>Confirm password</span>
                <input type="password" required minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
              </label>
              <label className="auth-check auth-check-block">
                <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
                <span>I accept the terms of service and privacy notice.</span>
              </label>
              <button type="submit" className="auth-btn-primary auth-btn-full" disabled={submitting}>
                {submitting ? 'Accepting…' : 'Accept invitation'}
              </button>
            </form>
          </>
        ) : null}
      </div>
    </AuthLayout>
  )
}
